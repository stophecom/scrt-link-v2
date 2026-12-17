import { error } from '@sveltejs/kit';

import { getGuideDocs, markdownHeaders, renderDocMarkdown } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// The docs overview (/docs) as Markdown.
export const GET: RequestHandler = ({ url }) => {
	const doc = getGuideDocs().get('index');
	if (!doc) error(404, 'Not found');
	return new Response(renderDocMarkdown(doc, url.origin), { headers: markdownHeaders() });
};
