// Authorization Server Metadata (RFC 8414) for the OAuth server of the hosted MCP endpoint
// (#lib/server/oauth.ts).

import { json, type RequestHandler } from '@sveltejs/kit';

import { authorizationServerMetadata } from '#lib/server/oauth.ts';

const CORS = { 'Access-Control-Allow-Origin': '*' };

export const GET: RequestHandler = ({ url }) =>
	json(authorizationServerMetadata(url.origin), { headers: CORS });

export const OPTIONS: RequestHandler = () =>
	new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET' } });
