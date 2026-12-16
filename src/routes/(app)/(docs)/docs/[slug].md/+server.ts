import { error } from '@sveltejs/kit';

import { getGuideDocs, markdownHeaders, renderDocMarkdown } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// A guide as Markdown: /docs/<slug>.md, the source of "Copy as Markdown".
export const GET: RequestHandler = ({ params, url }) => {
	const doc = params.slug === 'index' ? undefined : getGuideDocs().get(params.slug);
	if (!doc) error(404, 'Not found');
	return new Response(renderDocMarkdown(doc, url.origin), { headers: markdownHeaders() });
};
