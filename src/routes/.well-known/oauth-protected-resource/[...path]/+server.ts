// Protected Resource Metadata (RFC 9728) for the MCP endpoint. MCP clients read it after a
// 401 from /api/mcp (path-aware: /.well-known/oauth-protected-resource/api/mcp) to find
// the authorization server. Older clients ask without the path suffix.

import { json, type RequestHandler } from '@sveltejs/kit';

import { protectedResourceMetadata } from '#lib/server/oauth.ts';

const CORS = { 'Access-Control-Allow-Origin': '*' };

export const GET: RequestHandler = ({ url }) =>
	json(protectedResourceMetadata(url.origin), { headers: CORS });

export const OPTIONS: RequestHandler = () =>
	new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET' } });
