// OAuth token revocation (RFC 7009): a chat app disconnecting scrt.link signs out here.
// Takes form posts from other origins: exempt from the CSRF check (#lib/server/csrf.ts).

import type { RequestHandler } from '@sveltejs/kit';

import { revokeToken } from '#lib/server/oauth.ts';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'POST',
	'Access-Control-Allow-Headers': 'Content-Type'
};

export const POST: RequestHandler = async ({ request }) => {
	const token = new URLSearchParams(await request.text()).get('token');
	if (token) await revokeToken(token);
	// Always 200, so the endpoint can't be used to probe which tokens exist.
	return new Response(null, { status: 200, headers: CORS });
};

export const OPTIONS: RequestHandler = () => new Response(null, { status: 204, headers: CORS });
