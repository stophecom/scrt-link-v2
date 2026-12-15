// OAuth token endpoint (authorization code with PKCE, refresh token) for MCP clients.
// Takes form posts from other origins: exempt from the CSRF check (#lib/server/csrf.ts).

import type { RequestHandler } from '@sveltejs/kit';

import { exchangeToken, OAuthRequestError } from '#lib/server/oauth.ts';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'POST',
	'Access-Control-Allow-Headers': 'Content-Type'
};

const withCors = (response: Response) => {
	for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
	return response;
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const params = new URLSearchParams(await request.text());
		const tokens = await exchangeToken(params);
		return withCors(Response.json(tokens, { headers: { 'Cache-Control': 'no-store' } }));
	} catch (e) {
		if (e instanceof OAuthRequestError) return withCors(e.toResponse());
		throw e;
	}
};

export const OPTIONS: RequestHandler = () => new Response(null, { status: 204, headers: CORS });
