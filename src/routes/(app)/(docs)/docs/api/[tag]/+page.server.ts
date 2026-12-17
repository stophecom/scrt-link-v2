import { error } from '@sveltejs/kit';

import { getApiTagPage } from '#lib/server/docs/api-reference.ts';

import type { PageServerLoad } from './$types';

// One resource of the API reference, built from the OpenAPI spec on the server (see
// ../+page.server.ts).
export const load: PageServerLoad = ({ params }) => {
	const reference = getApiTagPage(params.tag);
	if (!reference) error(404, 'Not found');
	return { reference };
};
