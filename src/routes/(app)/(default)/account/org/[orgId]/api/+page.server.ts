import { redirectLocalized } from '#lib/i18n.ts';

import type { PageServerLoad } from './$types';

// Organization keys are managed with personal ones on /account/api, which lists every
// organization the user owns or administers. This keeps old links and bookmarks working.
export const load: PageServerLoad = async ({ params }) =>
	redirectLocalized(308, `/account/api?owner=${encodeURIComponent(params.orgId)}`);
