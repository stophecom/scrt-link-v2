import { redirectLocalized } from '#lib/i18n.ts';

import type { RequestHandler } from './$types';

// The admin moved from /account/admin to /admin. Old links and bookmarks land on
// the same page there; /admin's own guard decides who gets in.
export const GET: RequestHandler = ({ params, url }) =>
	redirectLocalized(308, `/admin${params.path ? `/${params.path}` : ''}${url.search}`);
