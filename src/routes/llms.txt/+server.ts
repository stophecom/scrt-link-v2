import { buildLlmsTxt, markdownHeaders } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// Index of the developer docs for language models (https://llmstxt.org).
export const GET: RequestHandler = async ({ url }) =>
	new Response(await buildLlmsTxt(url.origin), {
		headers: markdownHeaders('text/plain; charset=utf-8')
	});
