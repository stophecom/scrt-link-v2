import { error } from '@sveltejs/kit';

import { loadGuide } from '#lib/docs/guides.ts';

import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params }) => {
	// The overview lives at /docs only.
	const guide = params.slug === 'index' ? null : await loadGuide(params.slug);
	if (!guide) error(404, 'Not found');
	return { guide };
};
