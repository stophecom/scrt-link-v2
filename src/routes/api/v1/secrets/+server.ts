import { sha256Hash } from '@scrt-link/core';
import { json, type RequestHandler } from '@sveltejs/kit';

import { isOriginalHostname } from '#lib/app-routing.ts';
import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { SecretType } from '#lib/data/enums.ts';
import { exceededSecretOptionLimit, isSecretTypeAllowed } from '#lib/secret-policy.ts';
import {
	authenticateApiKey,
	describeApiClient,
	isApiKeyRateLimited
} from '#lib/server/api-auth.ts';
import { auditRequestContext, resolveAuditOrganizationId } from '#lib/server/audit.ts';
import { syncContactOnMilestone } from '#lib/server/crm.ts';
import { isMemberOfOrganization } from '#lib/server/organization.ts';
import { fetchSecrets, saveSecret } from '#lib/server/secrets.ts';
import { getWhiteLabelSiteByHost } from '#lib/server/whiteLabelSite.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

const corsHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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
	const receivedChecksum = request.headers.get('x-checksum');
	const host = request.headers.get('x-host') || undefined;

	const authResult = await authenticateApiKey(request, {
		scope: ApiKeyScope.SECRETS_WRITE,
		missingTokenStatus: 403
	});
	if (!authResult.ok) {
		return jsonWithCors(authResult.body, { status: authResult.status });
	}
	const { auth } = authResult;
	const userId = auth.user?.id;
	const userTier = auth.user?.subscriptionTier ?? undefined;
	const keyOrganizationId = auth.organizationId;
	const planLimits = auth.planLimits;

	// Agents get a per-key budget: an injected agent looping on create shouldn't be able
	// to mint links without bound. Plain API integrations keep their current behavior.
	if (auth.agent && (await isApiKeyRateLimited(auth.apiKeyId, 'agent:create', [30, 60_000]))) {
		return jsonWithCors({ error: 'Too many requests.' }, { status: 429 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonWithCors({ error: 'Invalid JSON.' }, { status: 400 });
	}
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
					apiKeyId: auth.apiKeyId,
					userId,
					email: auth.user?.email
				},
				context: auditRequestContext(event, { client: describeApiClient(auth.agent) }),
				source: auth.agent ? 'mcp' : 'api'
			}
		});
		await syncContactOnMilestone(userId);
		return jsonWithCors({ receiptId, expiresIn, expiresAt, viewLimit: validation.data.viewLimit });
	} catch (error) {
		console.error(error);
		return jsonWithCors({ error: `Couldn't save secret.` }, { status: 400 });
	}
};

/**
 * The key owner's secrets on the main site, as metadata: receipt id, expiry, status.
 * Never content, meta or public notes (free text a person wrote, which an agent
 * reading this list must not take for instructions).
 */
export const GET: RequestHandler = async ({ request }) => {
	const authResult = await authenticateApiKey(request, { scope: ApiKeyScope.SECRETS_READ });
	if (!authResult.ok) {
		return jsonWithCors(authResult.body, { status: authResult.status });
	}
	const { auth } = authResult;
	if (!auth.user || auth.organizationId) {
		return jsonWithCors({ error: 'Listing secrets needs a personal API key.' }, { status: 400 });
	}
	if (await isApiKeyRateLimited(auth.apiKeyId, 'secrets:read', [120, 60_000])) {
		return jsonWithCors({ error: 'Too many requests.' }, { status: 429 });
	}

	const rows = await fetchSecrets({ userId: auth.user.id });
	const now = new Date();
	return jsonWithCors({
		secrets: rows.map((row) => ({
			receiptId: row.receiptId,
			expiresAt: row.expiresAt,
			retrievedAt: row.retrievedAt,
			// Viewing keeps the ciphertext until the cleanup job; only destroying wipes it.
			status: row.destroyed
				? 'destroyed'
				: row.retrievedAt
					? 'viewed'
					: row.expiresAt < now
						? 'expired'
						: 'active'
		}))
	});
};
