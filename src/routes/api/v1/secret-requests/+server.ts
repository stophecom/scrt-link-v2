import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import {
	authenticateApiKey,
	describeApiClient,
	isApiKeyRateLimited
} from '#lib/server/api-auth.ts';
import { auditRequestContext, resolveAuditOrganizationId } from '#lib/server/audit.ts';
import { getPostgresErrorCode, PG_UNIQUE_VIOLATION } from '#lib/server/db/errors.ts';
import { listAgentRequests, saveSecretRequest } from '#lib/server/secret-requests.ts';

// Secret requests made through the API by a client that keeps the private key (the
// scrt.link MCP server). No CORS headers: these endpoints are for server-side clients,
// and a browser page holding someone's key has no business calling them.

const agentRequestSchema = (expirationOptions: number[]) =>
	z
		.object({
			requestIdHash: z.string().regex(/^[0-9a-f]{64}$/), // SHA-256 hex of the request id
			publicKey: z.string().min(100).max(600), // RSA-2048 public JWK
			encryptedNote: z.string().max(10_000).optional(),
			expiresIn: z
				.number()
				.int()
				.refine((value) => expirationOptions.includes(value), {
					message: `Valid options are: ${expirationOptions.join(', ')}`
				})
		})
		// Unknown fields are refused rather than dropped: a wrapped private key or an
		// attachment flag in the body means a client that misunderstands this flow.
		.strict();

const requireRequestsApi = async (request: Request, scope: ApiKeyScope) => {
	const result = await authenticateApiKey(request, { scope });
	if (!result.ok) return result;
	const { auth } = result;
	if (auth.organizationId || !auth.user) {
		return {
			ok: false as const,
			status: 400,
			body: { error: 'Secret requests through the API need a personal API key.' }
		};
	}
	if (!auth.planLimits.secretRequests) {
		return {
			ok: false as const,
			status: 403,
			body: { error: 'Secret requests require a premium plan.' }
		};
	}
	return { ok: true as const, auth, user: auth.user };
};

/** Creates a text-only request whose private key the client keeps. */
export const POST: RequestHandler = async (event) => {
	const result = await requireRequestsApi(event.request, ApiKeyScope.REQUESTS_WRITE);
	if (!result.ok) return json(result.body, { status: result.status });
	const { auth, user } = result;

	if (await isApiKeyRateLimited(auth.apiKeyId, 'requests:create', [20, 60_000])) {
		return json({ error: 'Too many requests.' }, { status: 429 });
	}

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON.' }, { status: 400 });
	}

	const validation = agentRequestSchema(auth.planLimits.expirationOptions).safeParse(body);
	if (!validation.success) {
		return json(
			{ error: 'Invalid request', issues: z.flattenError(validation.error) },
			{ status: 400 }
		);
	}

	const organizationId = await resolveAuditOrganizationId({
		userId: user.id,
		personalTier: user.subscriptionTier ?? undefined
	});

	let saved: Awaited<ReturnType<typeof saveSecretRequest>>;
	try {
		saved = await saveSecretRequest({
			userId: user.id,
			data: { ...validation.data, allowText: true, allowAttachment: false },
			audit: {
				organizationId,
				actor: { type: 'api_key', apiKeyId: auth.apiKeyId, userId: user.id, email: user.email },
				context: auditRequestContext(event, { client: describeApiClient(auth.agent) })
			}
		});
	} catch (error) {
		// requestIdHash is unique: a client resending the same request, not a server fault.
		if (getPostgresErrorCode(error) === PG_UNIQUE_VIOLATION) {
			return json({ error: 'A request with this requestIdHash already exists.' }, { status: 409 });
		}
		throw error;
	}

	return json(
		{ receiptId: saved.receiptId, expiresAt: saved.expiresAt, expiresIn: saved.expiresIn },
		{ status: 201 }
	);
};

/** The key owner's agent-held requests, as metadata. */
export const GET: RequestHandler = async ({ request }) => {
	const result = await requireRequestsApi(request, ApiKeyScope.REQUESTS_READ);
	if (!result.ok) return json(result.body, { status: result.status });

	if (await isApiKeyRateLimited(result.auth.apiKeyId, 'requests:read', [120, 60_000])) {
		return json({ error: 'Too many requests.' }, { status: 429 });
	}

	return json({ requests: await listAgentRequests(result.user.id) });
};
