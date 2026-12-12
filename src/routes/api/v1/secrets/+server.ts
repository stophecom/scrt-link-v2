import { sha256Hash } from '@scrt-link/core';
import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

import { isOriginalHostname } from '#lib/app-routing.ts';
import { SecretType, TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { exceededSecretOptionLimit, isSecretTypeAllowed } from '#lib/secret-policy.ts';
import { auditRequestContext, resolveAuditOrganizationId } from '#lib/server/audit.ts';
import { syncContactOnMilestone } from '#lib/server/crm.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey } from '#lib/server/db/schema.ts';
import { user } from '#lib/server/db/schema.ts';
import { isMfaRequiredButMissing } from '#lib/server/mfa.ts';
import {
	getEffectiveTierForUser,
	getOrganizationById,
	isMemberOfOrganization
} from '#lib/server/organization.ts';
import { saveSecret } from '#lib/server/secrets.ts';
import { getWhiteLabelSiteByHost } from '#lib/server/whiteLabelSite.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

const corsHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Checksum, X-Host'
};

type JsonWithCors = typeof json;
const jsonWithCors: JsonWithCors = (data, init) =>
	json(data, {
		headers: corsHeaders,
		...init
	});

// Handle CORS
export async function OPTIONS() {
	return new Response(null, {
		status: 204,
		headers: corsHeaders
	});
}

export const POST: RequestHandler = async (event) => {
	const { request } = event;
	const authorizationHeader = request.headers.get('authorization');
	const receivedChecksum = request.headers.get('x-checksum');
	const host = request.headers.get('x-host') || undefined;

	if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
		return jsonWithCors({ error: 'No API bearer token provided.' }, { status: 403 });
	}

	const token = authorizationHeader.split(' ')[1];
	const [userWithApiKey] = await db
		.select()
		.from(apiKey)
		.leftJoin(user, eq(user.id, apiKey.userId))
		.where(and(eq(apiKey.key, token), eq(apiKey.revoked, false)));

	if (!userWithApiKey || !userWithApiKey.api_key) {
		return jsonWithCors({ error: 'Invalid API key.' }, { status: 403 });
	}

	const userId = userWithApiKey.user?.id;

	// A key stops working while its creator is in an organization that requires two-factor
	// authentication and hasn't turned it on (the account itself is locked to setup then).
	if (userId && (await isMfaRequiredButMissing(userId))) {
		return jsonWithCors(
			{ error: 'The owner of this API key must turn on two-factor authentication.' },
			{ status: 403 }
		);
	}

	const userTier = userWithApiKey.user?.subscriptionTier ?? undefined;
	const keyOrganizationId = userWithApiKey.api_key.organizationId;

	// Organization keys derive their limits from the organization's own plan, so the key keeps
	// working as configured even if the member who created it changes plan or leaves the org.
	let effectiveTier: TierOptions | undefined;
	if (keyOrganizationId) {
		const org = await getOrganizationById({ organizationId: keyOrganizationId });
		effectiveTier = org?.subscriptionTier ?? undefined;
	} else {
		effectiveTier = userId
			? await getEffectiveTierForUser(userId, userTier ?? TierOptions.CONFIDENTIAL)
			: userTier;
	}

	const planLimits = getUserPlanLimits(effectiveTier);

	if (!planLimits.apiAccess) {
		return jsonWithCors({ error: 'API access requires a premium plan.' }, { status: 403 });
	}

	const body = await request.json();
	const validation = secretFormSchema().safeParse(body);

	if (!validation.success) {
		return jsonWithCors(
			{ error: 'Invalid request', issues: validation.error.flatten() },
			{ status: 400 }
		);
	}

	const exceeded = exceededSecretOptionLimit(planLimits, validation.data);
	if (exceeded) {
		return jsonWithCors(
			{ error: `Your plan doesn't include this ${exceeded} option.` },
			{
				status: 403
			}
		);
	}

	// Validate checksum
	const payload = JSON.stringify(body);
	const computedChecksum = await sha256Hash(payload);

	if (receivedChecksum !== computedChecksum) {
		return jsonWithCors({ error: 'Checksum mismatch.' }, { status: 400 });
	}

	let whiteLabelSiteId;
	// The white-label site the secret is created on, for audit attribution.
	let whiteLabelSiteOrganization: { organizationId: string | null } | undefined;
	let enabledSecretTypes: SecretType[] | undefined;
	if (keyOrganizationId) {
		// Organization keys are usable only on the organization's own white-label domain.
		if (!host || isOriginalHostname(host)) {
			return jsonWithCors(
				{
					error: `Organization API keys require the X-Host header to be set to the organization's white-label domain.`
				},
				{ status: 400 }
			);
		}

		const whiteLabelSiteResult = await getWhiteLabelSiteByHost(host);

		if (!whiteLabelSiteResult || whiteLabelSiteResult.organizationId !== keyOrganizationId) {
			return jsonWithCors(
				{ error: `Not allowed to create secret for host ${host}` },
				{ status: 400 }
			);
		}

		whiteLabelSiteId = whiteLabelSiteResult.id;
		whiteLabelSiteOrganization = whiteLabelSiteResult;
		enabledSecretTypes = whiteLabelSiteResult.enabledSecretTypes;
	} else if (host && !isOriginalHostname(host)) {
		const whiteLabelSiteResult = await getWhiteLabelSiteByHost(host);

		if (!whiteLabelSiteResult) {
			return jsonWithCors(
				{ error: `Not allowed to create secret for host ${host}` },
				{ status: 400 }
			);
		}

		whiteLabelSiteId = whiteLabelSiteResult.id;
		whiteLabelSiteOrganization = whiteLabelSiteResult;
		enabledSecretTypes = whiteLabelSiteResult.enabledSecretTypes;

		const organizationId = whiteLabelSiteResult?.organizationId;

		// For API users we need to check if user is allowed to use custom domain (white-label host)
		const isOwner =
			whiteLabelSiteResult?.userId !== null && whiteLabelSiteResult?.userId === userId;
		const isMemberOfWhiteLabelSiteOwningOrganization =
			userId && organizationId && (await isMemberOfOrganization(userId, organizationId));

		if (!isOwner && !isMemberOfWhiteLabelSiteOwningOrganization) {
			return jsonWithCors(
				{ error: `Not allowed to create secret for host ${host}` },
				{ status: 400 }
			);
		}
	}

	if (
		!isSecretTypeAllowed({
			secretType: validation.data.secretType ?? SecretType.TEXT,
			limits: planLimits,
			enabledSecretTypes
		})
	) {
		return jsonWithCors(
			{ error: `Secret type not available for this plan or host.` },
			{ status: 403 }
		);
	}

	try {
		const organizationId = await resolveAuditOrganizationId({
			userId,
			personalTier: userTier,
			apiKeyOrganizationId: keyOrganizationId,
			whiteLabelSite: whiteLabelSiteOrganization
		});

		const { receiptId, expiresIn, expiresAt } = await saveSecret({
			userId: userId,
			secretRequest: validation.data,
			secretType: validation.data.secretType,
			whiteLabelSiteId,
			audit: {
				organizationId,
				actor: {
					type: 'api_key',
					apiKeyId: userWithApiKey.api_key.id,
					userId,
					email: userWithApiKey.user?.email
				},
				context: auditRequestContext(event, { client: 'API' }),
				source: 'api'
			}
		});
		await syncContactOnMilestone(userId);
		return jsonWithCors({ receiptId, expiresIn, expiresAt, viewLimit: validation.data.viewLimit });
	} catch (error) {
		console.error(error);
		return jsonWithCors({ error: `Couldn't save secret.` }, { status: 400 });
	}
};
