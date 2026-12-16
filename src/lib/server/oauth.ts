// OAuth 2.1 authorization server for the hosted MCP server (/api/mcp). Server-only.
//
// Chat clients (Claude, ChatGPT) register themselves (Dynamic Client Registration,
// RFC 7591), send the person to /oauth/authorize to sign in and consent, and trade the
// code for tokens at /oauth/token (authorization code with PKCE S256, refresh tokens).
// Public clients only: no client secrets. Tokens are opaque 256-bit random strings; only
// their SHA-256 is stored, like API keys. Tokens are bound to the MCP endpoint URL
// (RFC 8707 `resource`), so they can't be replayed against another resource.

import { randomBytes } from 'node:crypto';

import { type AuthInfo, OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { sha256Hash } from '@scrt-link/core';
import { and, eq, gt, isNotNull, isNull, lt, notExists } from 'drizzle-orm';

import { db } from './db';
import { oauthAuthorizationCode, oauthClient, oauthToken } from './db/schema';

export const OAUTH_SCOPE = 'mcp';

const CODE_TTL_MS = 10 * 60_000;
const ACCESS_TOKEN_TTL_MS = 60 * 60_000;
// A connector stays signed in while used at least monthly; revoking it ends that at once.
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;

// A registered client nobody holds a token or code for is deleted after this long.
const UNUSED_CLIENT_TTL_MS = 30 * 24 * 60 * 60_000;

// 43 to 128 unreserved characters (RFC 7636 section 4.1).
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

const MAX_REDIRECT_URIS = 10;
const MAX_CLIENT_NAME_LENGTH = 100;

// --- Errors ---

/** An OAuth error response (RFC 6749 section 5.2): `error` code and a description. */
export class OAuthRequestError extends Error {
	constructor(
		readonly code:
			| 'invalid_request'
			| 'invalid_client'
			| 'invalid_grant'
			| 'unsupported_grant_type'
			| 'invalid_redirect_uri'
			| 'invalid_client_metadata'
			| 'invalid_target',
		message: string,
		readonly status = 400
	) {
		super(message);
	}

	toResponse() {
		return Response.json(
			{ error: this.code, error_description: this.message },
			{ status: this.status, headers: { 'Cache-Control': 'no-store' } }
		);
	}
}

// --- Helpers ---

const randomToken = () => randomBytes(32).toString('base64url');

const hashToken = (token: string) => sha256Hash(token);

/** base64url(SHA-256(verifier)), the PKCE S256 transform (RFC 7636 section 4.2). */
const pkceChallenge = async (verifier: string) =>
	Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString(
		'base64url'
	);

/** RFC 8707 resource values compare without fragment and trailing slash (as the SDK does). */
export const normalizeResource = (value: string) => {
	const url = new URL(value);
	url.hash = '';
	return url.href.replace(/\/$/, '');
};

/** Whether a client-sent resource names `granted`; a value that isn't a URL never does. */
const isSameResource = (value: string, granted: string) => {
	try {
		return normalizeResource(value) === granted;
	} catch {
		return false;
	}
};

/**
 * Redirect URIs a client may register: HTTPS, or HTTP on a loopback address (desktop and
 * CLI clients, RFC 8252). No fragments, no credentials.
 */
export const isAllowedRedirectUri = (value: string) => {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.hash || url.username || url.password) return false;
	if (url.protocol === 'https:') return true;
	return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
};

// --- Clients ---

/** Registers a public client (RFC 7591). Returns the registration response body. */
export const registerClient = async (metadata: unknown) => {
	const body = (metadata ?? {}) as Record<string, unknown>;
	const redirectUris = body.redirect_uris;
	if (
		!Array.isArray(redirectUris) ||
		redirectUris.length === 0 ||
		redirectUris.length > MAX_REDIRECT_URIS ||
		!redirectUris.every((uri) => typeof uri === 'string' && isAllowedRedirectUri(uri))
	) {
		throw new OAuthRequestError(
			'invalid_redirect_uri',
			'redirect_uris must list HTTPS (or loopback HTTP) URLs.'
		);
	}
	// Only public clients with PKCE: a client asking for a secret gets none.
	const authMethod = body.token_endpoint_auth_method ?? 'none';
	if (authMethod !== 'none') {
		throw new OAuthRequestError(
			'invalid_client_metadata',
			'Only public clients are supported (token_endpoint_auth_method "none").'
		);
	}
	const clientName =
		typeof body.client_name === 'string'
			? body.client_name.trim().slice(0, MAX_CLIENT_NAME_LENGTH) || null
			: null;

	const [client] = await db
		.insert(oauthClient)
		.values({ id: `mcp_${randomToken()}`, clientName, redirectUris: redirectUris as string[] })
		.returning();

	return {
		client_id: client.id,
		client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
		client_name: client.clientName ?? undefined,
		redirect_uris: client.redirectUris,
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none',
		scope: OAUTH_SCOPE
	};
};

export const getClient = async (clientId: string) => {
	const [client] = await db.select().from(oauthClient).where(eq(oauthClient.id, clientId));
	return client ?? null;
};

// --- Authorization ---

export type AuthorizationRequest = {
	clientId: string;
	clientName: string | null;
	redirectUri: string;
	codeChallenge: string;
	state: string | null;
	resource: string;
};

/**
 * Validates an /oauth/authorize query. Errors about the client or redirect URI are thrown
 * (they must be shown, never redirected to an unverified URI); others are returned so the
 * caller can redirect them back to the client.
 */
export const parseAuthorizationRequest = async (
	params: URLSearchParams,
	{ defaultResource }: { defaultResource: string }
): Promise<
	| { ok: true; request: AuthorizationRequest }
	| { ok: false; redirectUri: string; state: string | null; error: string; description: string }
> => {
	const clientId = params.get('client_id');
	const client = clientId ? await getClient(clientId) : null;
	if (!client) throw new OAuthRequestError('invalid_client', 'Unknown client.');

	// One registered URI may be omitted; otherwise it must match exactly (OAuth 2.1).
	const requested = params.get('redirect_uri');
	const redirectUri =
		requested ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null);
	if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
		throw new OAuthRequestError('invalid_redirect_uri', 'This redirect URI is not registered.');
	}

	const state = params.get('state');
	const fail = (error: string, description: string) =>
		({ ok: false, redirectUri, state, error, description }) as const;

	if (params.get('response_type') !== 'code') {
		return fail('unsupported_response_type', 'Only response_type=code is supported.');
	}
	const codeChallenge = params.get('code_challenge');
	if (!codeChallenge || params.get('code_challenge_method') !== 'S256') {
		return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required.');
	}
	const scope = params.get('scope');
	if (scope && !scope.split(' ').every((s) => s === OAUTH_SCOPE)) {
		return fail('invalid_scope', `The only scope is "${OAUTH_SCOPE}".`);
	}
	let resource: string;
	try {
		resource = normalizeResource(params.get('resource') ?? defaultResource);
	} catch {
		return fail('invalid_target', 'resource must be a URL.');
	}
	if (resource !== normalizeResource(defaultResource)) {
		return fail('invalid_target', 'Unknown resource.');
	}

	return {
		ok: true,
		request: {
			clientId: client.id,
			clientName: client.clientName,
			redirectUri,
			codeChallenge,
			state,
			resource
		}
	};
};

/** Builds the redirect back to the client with `params` (code or error) and the state. */
export const clientRedirect = (
	redirectUri: string,
	state: string | null,
	params: Record<string, string>
) => {
	const url = new URL(redirectUri);
	for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
	if (state) url.searchParams.set('state', state);
	return url.href;
};

/** Issues a single-use authorization code after the user consented. */
export const createAuthorizationCode = async (request: AuthorizationRequest, userId: string) => {
	const code = randomToken();
	await db.insert(oauthAuthorizationCode).values({
		codeHash: await hashToken(code),
		clientId: request.clientId,
		userId,
		redirectUri: request.redirectUri,
		codeChallenge: request.codeChallenge,
		resource: request.resource,
		expiresAt: new Date(Date.now() + CODE_TTL_MS)
	});
	return code;
};

// --- Tokens ---

const issueTokens = async ({
	grantId,
	clientId,
	userId,
	resource
}: {
	grantId: string;
	clientId: string;
	userId: string;
	resource: string;
}) => {
	const accessToken = randomToken();
	const refreshToken = randomToken();
	const now = Date.now();
	await db.insert(oauthToken).values([
		{
			tokenHash: await hashToken(accessToken),
			kind: 'access',
			grantId,
			clientId,
			userId,
			resource,
			expiresAt: new Date(now + ACCESS_TOKEN_TTL_MS)
		},
		{
			tokenHash: await hashToken(refreshToken),
			kind: 'refresh',
			grantId,
			clientId,
			userId,
			resource,
			expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS)
		}
	]);
	return {
		access_token: accessToken,
		token_type: 'Bearer',
		expires_in: ACCESS_TOKEN_TTL_MS / 1000,
		refresh_token: refreshToken,
		scope: OAUTH_SCOPE
	};
};

/** Handles a token request body (`application/x-www-form-urlencoded`). */
export const exchangeToken = async (params: URLSearchParams) => {
	const clientId = params.get('client_id');
	if (!clientId || !(await getClient(clientId))) {
		throw new OAuthRequestError('invalid_client', 'Unknown client.', 401);
	}

	const grantType = params.get('grant_type');

	if (grantType === 'authorization_code') {
		const code = params.get('code');
		const verifier = params.get('code_verifier');
		if (!code || !verifier) {
			throw new OAuthRequestError('invalid_request', 'code and code_verifier are required.');
		}
		const codeHash = await hashToken(code);
		const grantId = crypto.randomUUID();
		// Marking the code used claims it (atomically: a concurrent exchange finds it used).
		// Any failure below still uses it up, so a stolen code can't be retried.
		const [row] = await db
			.update(oauthAuthorizationCode)
			.set({ usedAt: new Date(), grantId })
			.where(
				and(eq(oauthAuthorizationCode.codeHash, codeHash), isNull(oauthAuthorizationCode.usedAt))
			)
			.returning();
		if (!row) {
			// A replayed code: whoever exchanged it first may not be the client (RFC 6749
			// section 4.1.2), so the tokens it was exchanged for are revoked.
			const [used] = await db
				.select({ grantId: oauthAuthorizationCode.grantId })
				.from(oauthAuthorizationCode)
				.where(eq(oauthAuthorizationCode.codeHash, codeHash));
			if (used?.grantId) await revokeGrant(used.grantId);
			throw new OAuthRequestError('invalid_grant', 'Invalid or expired authorization code.');
		}
		if (
			row.clientId !== clientId ||
			row.expiresAt.getTime() < Date.now() ||
			!CODE_VERIFIER_PATTERN.test(verifier) ||
			row.codeChallenge !== (await pkceChallenge(verifier)) ||
			// redirect_uri is optional in OAuth 2.1; when sent it must match the authorization.
			(params.has('redirect_uri') && params.get('redirect_uri') !== row.redirectUri)
		) {
			throw new OAuthRequestError('invalid_grant', 'Invalid or expired authorization code.');
		}
		const resource = params.get('resource');
		if (resource && !isSameResource(resource, row.resource)) {
			throw new OAuthRequestError('invalid_target', 'The resource does not match the grant.');
		}
		return issueTokens({
			grantId,
			clientId,
			userId: row.userId,
			resource: row.resource
		});
	}

	if (grantType === 'refresh_token') {
		const refreshToken = params.get('refresh_token');
		if (!refreshToken) {
			throw new OAuthRequestError('invalid_request', 'refresh_token is required.');
		}
		const tokenHash = await hashToken(refreshToken);
		// Rotation: the old refresh token is marked used here (atomically), so a stolen copy
		// works at most once, and its second use gives the theft away.
		const [row] = await db
			.update(oauthToken)
			.set({ usedAt: new Date() })
			.where(
				and(
					eq(oauthToken.tokenHash, tokenHash),
					eq(oauthToken.kind, 'refresh'),
					isNull(oauthToken.usedAt)
				)
			)
			.returning();
		if (!row) {
			// Reuse: the attacker or the client holds the rotated token, and the server can't
			// tell which, so the whole grant goes (OAuth 2.1 section 4.3.1).
			const [used] = await db
				.select({ grantId: oauthToken.grantId })
				.from(oauthToken)
				.where(
					and(
						eq(oauthToken.tokenHash, tokenHash),
						eq(oauthToken.kind, 'refresh'),
						isNotNull(oauthToken.usedAt)
					)
				);
			if (used) await revokeGrant(used.grantId);
			throw new OAuthRequestError('invalid_grant', 'Invalid or expired refresh token.');
		}
		if (row.clientId !== clientId || row.expiresAt.getTime() < Date.now()) {
			throw new OAuthRequestError('invalid_grant', 'Invalid or expired refresh token.');
		}
		return issueTokens({
			grantId: row.grantId,
			clientId,
			userId: row.userId,
			resource: row.resource
		});
	}

	throw new OAuthRequestError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
};

/**
 * Revokes a token (RFC 7009) and every other token of its grant, so disconnecting a
 * client in the chat app signs it out completely. Unknown tokens are not an error.
 */
export const revokeToken = async (token: string) => {
	const [row] = await db
		.select({ grantId: oauthToken.grantId })
		.from(oauthToken)
		.where(eq(oauthToken.tokenHash, await hashToken(token)));
	if (row) await revokeGrant(row.grantId);
};

/** Deletes every token of a grant (one consent). */
const revokeGrant = (grantId: string) =>
	db.delete(oauthToken).where(eq(oauthToken.grantId, grantId));

/**
 * Disconnects every MCP client of a user: deletes their tokens and pending codes. For
 * security events that sign the user out elsewhere (turning two-factor on or off).
 */
export const revokeUserGrants = async (userId: string) => {
	await db.delete(oauthToken).where(eq(oauthToken.userId, userId));
	await db.delete(oauthAuthorizationCode).where(eq(oauthAuthorizationCode.userId, userId));
};

/** Verifies an access token for the MCP SDK's bearer check. Throws for unknown tokens. */
export const verifyAccessToken = async (token: string): Promise<AuthInfo> => {
	const [row] = await db
		.select()
		.from(oauthToken)
		.where(
			and(
				eq(oauthToken.tokenHash, await hashToken(token)),
				eq(oauthToken.kind, 'access'),
				gt(oauthToken.expiresAt, new Date())
			)
		);
	if (!row) {
		// The SDK answers an invalid_token OAuthError with 401 and the resource metadata URL.
		throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or expired access token.');
	}
	return {
		token,
		clientId: row.clientId,
		scopes: [OAUTH_SCOPE],
		expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
		resource: new URL(row.resource),
		extra: { userId: row.userId }
	};
};

// --- Cleanup ---

/**
 * Deletes expired codes and tokens, and clients registered over 30 days ago that no
 * longer hold any (cron). Registration is open, so unused clients would otherwise pile up.
 */
export const purgeExpiredOAuthRows = async () => {
	const now = new Date();
	await db.delete(oauthAuthorizationCode).where(lt(oauthAuthorizationCode.expiresAt, now));
	await db.delete(oauthToken).where(lt(oauthToken.expiresAt, now));
	await db
		.delete(oauthClient)
		.where(
			and(
				lt(oauthClient.createdAt, new Date(now.getTime() - UNUSED_CLIENT_TTL_MS)),
				notExists(
					db
						.select({ one: oauthToken.clientId })
						.from(oauthToken)
						.where(eq(oauthToken.clientId, oauthClient.id))
				),
				notExists(
					db
						.select({ one: oauthAuthorizationCode.clientId })
						.from(oauthAuthorizationCode)
						.where(eq(oauthAuthorizationCode.clientId, oauthClient.id))
				)
			)
		);
};

// --- Discovery ---

/** The MCP endpoint, which is the protected resource tokens are bound to. */
export const mcpResourceUrl = (origin: string) => `${origin}/api/mcp`;

/** Authorization Server Metadata (RFC 8414) for /.well-known/oauth-authorization-server. */
export const authorizationServerMetadata = (origin: string) => ({
	issuer: origin,
	authorization_endpoint: `${origin}/oauth/authorize`,
	token_endpoint: `${origin}/oauth/token`,
	registration_endpoint: `${origin}/oauth/register`,
	revocation_endpoint: `${origin}/oauth/revoke`,
	response_types_supported: ['code'],
	grant_types_supported: ['authorization_code', 'refresh_token'],
	code_challenge_methods_supported: ['S256'],
	token_endpoint_auth_methods_supported: ['none'],
	revocation_endpoint_auth_methods_supported: ['none'],
	scopes_supported: [OAUTH_SCOPE],
	service_documentation: `${origin}/mcp`
});

/** Protected Resource Metadata (RFC 9728) for /.well-known/oauth-protected-resource. */
export const protectedResourceMetadata = (origin: string) => ({
	resource: mcpResourceUrl(origin),
	authorization_servers: [origin],
	scopes_supported: [OAUTH_SCOPE],
	bearer_methods_supported: ['header'],
	resource_name: 'scrt.link',
	resource_documentation: `${origin}/mcp`
});
