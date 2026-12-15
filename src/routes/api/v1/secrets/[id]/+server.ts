import type { RequestHandler } from '@sveltejs/kit';
import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { m } from '#lib/paraglide/messages.js';
import { isSecretServedFrom } from '#lib/secret-policy.ts';
import { authenticateApiKey, describeApiClient } from '#lib/server/api-auth.ts';
import { auditRequestContext, tryRecordAuditEvent } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { secret } from '#lib/server/db/schema.ts';

export const POST: RequestHandler = async ({ params, locals }) => {
	const secretId = params.id;

	try {
		if (!secretId) {
			throw Error('No secret id provided.');
		}

		const [result] = await db.select().from(secret).where(eq(secret.secretIdHash, secretId));

		if (!result) {
			throw Error(`No secret for id ${secretId}.`);
		}

		if (result?.expiresAt < new Date()) {
			throw Error(`This secret has expired.`);
		}

		if (result?.retrievedAt || result.viewCount >= result.viewLimit) {
			throw Error(`This secret has already been accessed and therefore no longer exists.`);
		}

		// Secrets are bound to the origin they were created on, in both directions:
		// a tenant's secrets only on its domain, the main app's never on a tenant's.
		// `locals.whiteLabelSite` is resolved from the request host (see hooks).
		if (!isSecretServedFrom(result.whiteLabelSiteId, locals.whiteLabelSite?.id)) {
			throw Error(`Host mismatch. The secret can't get accessed from this host.`);
		}

		return json({
			isPasswordProtected: !!result.passwordHash,
			remainingViews: result.viewLimit - result.viewCount
		});
	} catch (e) {
		console.error(e);

		error(400, m.pretty_swift_parrot_ask());
	}
};

/**
 * Destroys a secret by its receipt id: for the signed-in owner, or for the owner of a
 * personal API key (`Authorization: Bearer ak_…`). Agents may still clean up after the
 * agent policy turned them off.
 */
export const DELETE: RequestHandler = async (event) => {
	const { params, locals, request } = event;
	const secretReceiptId = params.id;

	if (request.headers.get('authorization')?.startsWith('Bearer ')) {
		const authResult = await authenticateApiKey(request, {
			scope: ApiKeyScope.SECRETS_WRITE,
			allowBlockedAgent: true
		});
		if (!authResult.ok) return json(authResult.body, { status: authResult.status });
		const { auth } = authResult;
		if (!auth.user || auth.organizationId) {
			return json({ error: 'Destroying secrets needs a personal API key.' }, { status: 400 });
		}

		const destroyed = secretReceiptId
			? await destroyOwnSecret(secretReceiptId, auth.user.id)
			: null;
		if (!destroyed) return json({ error: 'Secret not found.' }, { status: 404 });

		if (destroyed.organizationId) {
			await tryRecordAuditEvent({
				organizationId: destroyed.organizationId,
				action: AuditAction.SECRET_DELETED,
				actor: {
					type: 'api_key',
					apiKeyId: auth.apiKeyId,
					userId: auth.user.id,
					email: auth.user.email
				},
				target: { type: 'secret', id: secretReceiptId },
				whiteLabelSiteId: destroyed.whiteLabelSiteId,
				context: auditRequestContext(event, { client: describeApiClient(auth.agent) })
			});
		}
		return json({ receiptId: secretReceiptId, status: 'destroyed' });
	}

	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	try {
		if (!secretReceiptId) {
			throw Error('No secret id provided.');
		}

		const destroyed = await destroyOwnSecret(secretReceiptId, locals.user.id);
		if (!destroyed) {
			throw Error(`No secret with receipt id ${secretReceiptId} owned by this user.`);
		}

		if (destroyed.organizationId) {
			await tryRecordAuditEvent({
				organizationId: destroyed.organizationId,
				action: AuditAction.SECRET_DELETED,
				actor: { type: 'user', userId: locals.user.id, email: locals.user.email },
				target: { type: 'secret', id: secretReceiptId },
				whiteLabelSiteId: destroyed.whiteLabelSiteId,
				context: auditRequestContext(event)
			});
		}

		return json({ message: m.petty_alive_albatross_stir() });
	} catch (e) {
		console.error(e);
		return error(400, 'Not able to destroy secret.');
	}
};

/** Wipes the owner's secret (content and meta) and marks it retrieved. Null if not theirs. */
const destroyOwnSecret = async (receiptId: string, userId: string) => {
	const [row] = await db
		.update(secret)
		.set({ retrievedAt: new Date(), meta: null, content: null })
		.where(and(eq(secret.receiptId, receiptId), eq(secret.userId, userId)))
		.returning({
			organizationId: secret.organizationId,
			whiteLabelSiteId: secret.whiteLabelSiteId
		});
	return row ?? null;
};
