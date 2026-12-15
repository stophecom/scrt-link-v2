// Hosted MCP endpoint (Streamable HTTP, stateless) for chat clients such as Claude and
// ChatGPT. Serves the create-secret MCP App, see #lib/server/mcp-app.ts.
//
// Every request needs an OAuth access token (#lib/server/oauth.ts). Without one the answer
// is 401 with the resource metadata URL, which is how MCP clients discover where to sign in.

import {
	bearerAuthChallengeResponse,
	createMcpHandler,
	getOAuthProtectedResourceMetadataUrl,
	OAuthError,
	OAuthErrorCode,
	verifyBearerToken
} from '@modelcontextprotocol/server';
import type { RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { isAgentAllowed } from '#lib/server/api-auth.ts';
import { auditRequestContext } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { user as userTable } from '#lib/server/db/schema.ts';
import { createMcpAppServer } from '#lib/server/mcp-app.ts';
import { isMfaRequiredButMissing } from '#lib/server/mfa.ts';
import { mcpResourceUrl, OAUTH_SCOPE, verifyAccessToken } from '#lib/server/oauth.ts';
import { getEffectiveTierForUser } from '#lib/server/organization.ts';
import { dev } from '$app/env';

// The handler reads the body itself; secrets are ciphertext of at most 100k characters.
const MAX_BODY_BYTES = 1024 * 1024;

// Authentication is the bearer token, never cookies, so any origin may call
// (browser-based hosts and inspectors connect directly).
const corsHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
	'Access-Control-Allow-Headers':
		'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-Id',
	'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate'
};

const withCors = (response: Response) => {
	const headers = new Headers(response.headers);
	for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
};

const forbidden = (message: string) =>
	Response.json({ error: 'access_denied', error_description: message }, { status: 403 });

const handle: RequestHandler = async (event) => {
	const resource = new URL(mcpResourceUrl(event.url.origin));
	const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resource);

	let authInfo;
	try {
		authInfo = await verifyBearerToken(event.request.headers.get('authorization'), {
			verifier: { verifyAccessToken },
			expectedResource: resource,
			requiredScopes: [OAUTH_SCOPE],
			resourceMetadataUrl
		});
	} catch (e) {
		return withCors(bearerAuthChallengeResponse(e, { resourceMetadataUrl }));
	}

	const userId = authInfo.extra?.userId as string;
	const [account] = await db
		.select({ email: userTable.email, subscriptionTier: userTable.subscriptionTier })
		.from(userTable)
		.where(eq(userTable.id, userId));
	if (!account) {
		const deleted = new OAuthError(OAuthErrorCode.InvalidToken, 'The account no longer exists.');
		return withCors(bearerAuthChallengeResponse(deleted, { resourceMetadataUrl }));
	}

	// The same policies as API keys: organizations can turn agents off, and require
	// two-factor authentication before members act through any client.
	if (!(await isAgentAllowed({ userId, organizationId: null }))) {
		return withCors(forbidden('AI agent access is turned off for this account.'));
	}
	if (await isMfaRequiredButMissing(userId)) {
		return withCors(forbidden('Your organization requires two-factor authentication.'));
	}

	const tier = await getEffectiveTierForUser(
		userId,
		account.subscriptionTier ?? TierOptions.CONFIDENTIAL
	);

	const handler = createMcpHandler(
		() =>
			createMcpAppServer({
				origin: event.url.origin,
				user: {
					id: userId,
					email: account.email,
					subscriptionTier: account.subscriptionTier,
					planLimits: getUserPlanLimits(tier)
				},
				auditContext: auditRequestContext(event, { client: 'mcp-app' }),
				skipRateLimit: dev
			}),
		{ maxRequestBodySize: MAX_BODY_BYTES, responseMode: 'json' }
	);
	return withCors(await handler.fetch(event.request, { authInfo }));
};

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export const OPTIONS: RequestHandler = async () =>
	new Response(null, { status: 204, headers: corsHeaders });
