import { json, type RequestHandler } from '@sveltejs/kit';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import {
	authenticateApiKey,
	describeApiClient,
	isApiKeyRateLimited
} from '#lib/server/api-auth.ts';
import { auditRequestContext } from '#lib/server/audit.ts';
import {
	deleteSecretRequest,
	getAgentRequest,
	getRequestStatus,
	markRequestViewed
} from '#lib/server/secret-requests.ts';

// One agent-held secret request (see ../+server.ts), addressed by receipt id and
// scoped to the API key's owner. Only requests whose private key the client keeps are
// reachable here: a browser-made request's answer is for the owner's browser alone.

const personalAuth = async (
	request: Request,
	options: { scope: ApiKeyScope; allowBlockedAgent?: boolean }
) => {
	const result = await authenticateApiKey(request, options);
	if (!result.ok) return result;
	if (result.auth.organizationId || !result.auth.user) {
		return {
			ok: false as const,
			status: 400,
			body: { error: 'Secret requests through the API need a personal API key.' }
		};
	}
	return { ok: true as const, auth: result.auth, user: result.auth.user };
};

/**
 * Status of the request and, once answered, the encrypted answer (wrapped AES key and
 * AES-GCM ciphertext). The client decrypts it with the private key it kept.
 */
export const GET: RequestHandler = async (event) => {
	const result = await personalAuth(event.request, { scope: ApiKeyScope.REQUESTS_READ });
	if (!result.ok) return json(result.body, { status: result.status });
	const { auth, user } = result;

	if (await isApiKeyRateLimited(auth.apiKeyId, 'requests:read', [120, 60_000])) {
		return json({ error: 'Too many requests.' }, { status: 429 });
	}

	const row = event.params.receiptId
		? await getAgentRequest(event.params.receiptId, user.id)
		: null;
	if (!row) return json({ error: 'Request not found.' }, { status: 404 });

	const summary = {
		receiptId: row.receiptId,
		status: getRequestStatus(row),
		createdAt: row.createdAt,
		expiresAt: row.expiresAt,
		respondedAt: row.respondedAt
	};

	if (!row.respondedAt || !row.wrappedResponseKey || !row.encryptedResponseContent) {
		return json(summary);
	}

	await markRequestViewed(row.id, user.id, {
		actor: { type: 'api_key', apiKeyId: auth.apiKeyId, userId: user.id, email: user.email },
		context: auditRequestContext(event, { client: describeApiClient(auth.agent) })
	});

	return json({
		...summary,
		response: {
			wrappedResponseKey: row.wrappedResponseKey,
			encryptedResponseMeta: row.encryptedResponseMeta,
			encryptedResponseContent: row.encryptedResponseContent
		}
	});
};

/** Deletes the request and any answer. Allowed even when agents were turned off, for cleanup. */
export const DELETE: RequestHandler = async (event) => {
	const result = await personalAuth(event.request, {
		scope: ApiKeyScope.REQUESTS_WRITE,
		allowBlockedAgent: true
	});
	if (!result.ok) return json(result.body, { status: result.status });
	const { auth, user } = result;

	const row = event.params.receiptId
		? await getAgentRequest(event.params.receiptId, user.id)
		: null;
	if (!row) return json({ error: 'Request not found.' }, { status: 404 });

	await deleteSecretRequest(row.id, user.id, {
		actor: { type: 'api_key', apiKeyId: auth.apiKeyId, userId: user.id, email: user.email },
		context: auditRequestContext(event, { client: describeApiClient(auth.agent) })
	});

	return json({ receiptId: row.receiptId, status: 'deleted' });
};
