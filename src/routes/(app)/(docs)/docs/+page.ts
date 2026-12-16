import { error } from '@sveltejs/kit';

import { loadGuide } from '#lib/docs/guides.ts';

import type { PageLoad } from './$types';

export const load: PageLoad = async () => {
	const guide = await loadGuide('index');
	if (!guide) error(404, 'Not found');
	return { guide };
};
