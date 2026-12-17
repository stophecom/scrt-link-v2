// Serves the OpenAPI 3.1 description of the public API (#lib/server/openapi) as JSON,
// for API clients, code generators and AI tools. Public and CORS-open: it holds no
// account data. Not prerendered: the app prerenders nothing else (no crawl entries to
// add it to), and the CDN caches the response instead.

import { json, type RequestHandler } from '@sveltejs/kit';

import { openApiSpec } from '#lib/server/openapi/index.ts';

const corsHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type'
};

export const OPTIONS: RequestHandler = () =>
	new Response(null, { status: 204, headers: corsHeaders });

export const GET: RequestHandler = () =>
	json(openApiSpec, {
		headers: {
			...corsHeaders,
			// Changes only with a deployment: let the CDN keep it, browsers revalidate.
			'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'
		}
	});
