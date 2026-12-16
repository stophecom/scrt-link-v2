import { getApiReferenceDoc } from '#lib/server/docs/api-reference.ts';
import { markdownHeaders, renderDocMarkdown } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// The API reference overview as Markdown: /docs/api.md, the source of "Copy as Markdown".
export const GET: RequestHandler = ({ url }) =>
	new Response(renderDocMarkdown(getApiReferenceDoc('overview')!, url.origin), {
		headers: markdownHeaders()
	});
