// Hosted MCP endpoint (Streamable HTTP, stateless) for chat clients such as Claude and
// ChatGPT. Serves the create-secret MCP App, see #lib/server/mcp-app.ts.

import { createMcpHandler } from '@modelcontextprotocol/server';
import type { RequestHandler } from '@sveltejs/kit';

import { auditRequestContext } from '#lib/server/audit.ts';
import { createMcpAppServer } from '#lib/server/mcp-app.ts';
import { dev } from '$app/env';

// The handler reads the body itself; secrets are short ciphertext, so keep the bound low.
const MAX_BODY_BYTES = 256 * 1024;

// No cookies or other credentials are used, so any origin may call (browser-based hosts
// and inspectors connect directly).
const corsHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
	'Access-Control-Allow-Headers':
		'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-Id',
	'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version'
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

const handle: RequestHandler = async (event) => {
	const handler = createMcpHandler(
		() =>
			createMcpAppServer({
				origin: event.url.origin,
				clientAddress: event.getClientAddress(),
				auditContext: auditRequestContext(event, { client: 'mcp-app' }),
				skipRateLimit: dev
			}),
		{ maxRequestBodySize: MAX_BODY_BYTES, responseMode: 'json' }
	);
	return withCors(await handler.fetch(event.request));
};

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export const OPTIONS: RequestHandler = async () =>
	new Response(null, { status: 204, headers: corsHeaders });
