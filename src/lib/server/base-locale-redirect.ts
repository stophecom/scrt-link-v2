// Redirects base-locale-prefixed URLs (/en, /en/pricing) to their unprefixed form.
// Runs on the server, as a SvelteKit handle.
//
// The base locale lives at the unprefixed path, and every hreflang tag and the sitemap
// say so. Paraglide still serves /en/... though, with a canonical pointing at itself,
// so Google saw two self-canonical copies of every English page and reported them as
// duplicates. A permanent redirect folds the /en/ copies, and any links to them, into
// the real URL.

import type { Handle } from '@sveltejs/kit/hooks';

import { baseLocale } from '#lib/paraglide/runtime.js';

const BASE_LOCALE_PREFIX = new RegExp(`^/${baseLocale}(?=/|$)`);

/**
 * Returns the unprefixed path + query for a base-locale-prefixed URL (`/en/faq?x=1` →
 * `/faq?x=1`), or null when the URL carries no base-locale prefix.
 */
export const getBaseLocaleRedirect = (url: URL): string | null => {
	if (!BASE_LOCALE_PREFIX.test(url.pathname)) return null;
	const pathname = url.pathname.replace(BASE_LOCALE_PREFIX, '') || '/';
	return `${pathname}${url.search}`;
};

/** Handle that 301-redirects page loads of `/en/...` to the unprefixed URL. */
export const handleBaseLocaleRedirect: Handle = ({ event, resolve }) => {
	// Only page loads: a form POST to /en/... must not be turned into a GET.
	const { method } = event.request;
	if (method === 'GET' || method === 'HEAD') {
		const location = getBaseLocaleRedirect(event.url);
		if (location) {
			return new Response(null, { status: 301, headers: { location } });
		}
	}
	return resolve(event);
};
