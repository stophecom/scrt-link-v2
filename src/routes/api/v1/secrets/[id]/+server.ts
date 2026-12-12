import type { RequestHandler } from '@sveltejs/kit';
import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { AuditAction } from '#lib/data/audit.ts';
import { m } from '#lib/paraglide/messages.js';
import { isSecretServedFrom } from '#lib/secret-policy.ts';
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

// Only available for users with account
export const DELETE: RequestHandler = async (event) => {
	const { params, locals } = event;
	// Using receipt id
	const secretReceiptId = params.id;

	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	try {
		if (!secretReceiptId) {
			throw Error('No secret id provided.');
		}

		const [result] = await db.select().from(secret).where(eq(secret.receiptId, secretReceiptId));

		if (!result) {
			throw Error(`No secret with receipt id ${secretReceiptId} found.`);
		}

		if (result.userId !== locals.user.id) {
			throw Error(`User is not owner of the secret you try to delete.`);
		}

		// We update secret, and mark as retrieved.
		await db
			.update(secret)
			.set({ retrievedAt: new Date(), meta: null, content: null })
			.where(eq(secret.receiptId, secretReceiptId));

		if (result.organizationId) {
			await tryRecordAuditEvent({
				organizationId: result.organizationId,
				action: AuditAction.SECRET_DELETED,
				actor: { type: 'user', userId: locals.user.id, email: locals.user.email },
				target: { type: 'secret', id: secretReceiptId },
				whiteLabelSiteId: result.whiteLabelSiteId,
				context: auditRequestContext(event)
			});
		}

		return json({ message: m.petty_alive_albatross_stir() });
	} catch (e) {
		console.error(e);
		return error(400, 'Not able to destroy secret.');
	}
};
