import { buildLlmsFullTxt, markdownHeaders } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// The whole developer documentation as one Markdown file, for language models.
export const GET: RequestHandler = async ({ url }) =>
	new Response(await buildLlmsFullTxt(url.origin), {
		headers: markdownHeaders('text/plain; charset=utf-8')
	});
