import { error } from '@sveltejs/kit';

import { getApiReferenceDoc } from '#lib/server/docs/api-reference.ts';
import { markdownHeaders, renderDocMarkdown } from '#lib/server/docs/llms.ts';

import type { RequestHandler } from './$types';

// One resource of the API reference as Markdown: /docs/api/<tag>.md.
export const GET: RequestHandler = ({ params, url }) => {
	const doc = params.tag === 'overview' ? null : getApiReferenceDoc(params.tag);
	if (!doc) error(404, 'Not found');
	return new Response(renderDocMarkdown(doc, url.origin), { headers: markdownHeaders() });
};
