import { redirectLocalized } from '#lib/i18n.ts';

import type { PageServerLoad } from './$types';

// Moved to the developer docs.
export const load: PageServerLoad = async () => {
	return redirectLocalized(301, '/docs/mcp');
};
