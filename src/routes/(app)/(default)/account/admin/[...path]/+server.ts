import { error } from '@sveltejs/kit';

import { redirectLocalized } from '#lib/i18n.ts';

import type { RequestHandler } from './$types';

// The admin pages that exist under /admin. Anything else is a 404 here: params are
// decoded, so `..%2F%2Fevil.com` arrives as `..//evil.com`, and `/admin/..//evil.com`
// would normalize to the off-site `//evil.com`.
const ADMIN_PATH = /^(?:email-previews|users(?:\/[0-9a-f-]{36})?)?$/i;

// The admin moved from /account/admin to /admin. Old links and bookmarks land on
// the same page there; /admin's own guard decides who gets in.
export const GET: RequestHandler = ({ params, url }) => {
	const path = params.path ?? '';
	if (!ADMIN_PATH.test(path)) error(404);

	return redirectLocalized(308, `/admin${path ? `/${path}` : ''}${url.search}`);
};
