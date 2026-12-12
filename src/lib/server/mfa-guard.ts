import type { Handle } from '@sveltejs/kit/hooks';

// Where a member whose organization requires two-factor authentication can go before
// turning it on: the setup page (/account/profile; /account/settings on white-label
// sites), and the sign-in, encryption and sign-out flows that lead there.
const ALLOWED_PATHS = [
	'/account/profile',
	'/account/settings',
	'/login',
	'/encryption',
	'/set-password',
	'/recover-encryption',
	'/delete-account'
];

/** The path without its locale prefix (/de, /zh-CN). */
export const stripLocale = (pathname: string) =>
	pathname.replace(/^\/[a-z]{2}(-[A-Z]{2})?(?=\/|$)/, '') || '/';

export function isAllowedWithoutMfa(url: URL): boolean {
	const path = stripLocale(url.pathname).replace(/\/__data\.json$/, '') || '/';
	// Signing out is a form action on /account.
	if (path === '/account' && url.search.startsWith('?/logout')) return true;
	return ALLOWED_PATHS.some((allowed) => path === allowed || path.startsWith(allowed + '/'));
}

/** The page a member who must set up two-factor authentication is sent to. */
export const mfaSetupPath = (isWhiteLabel: boolean) =>
	isWhiteLabel ? '/account/settings' : '/account/profile';

/**
 * Enforces an organization's "require two-factor authentication" for every request,
 * not only page loads: layout loads don't run before form actions or endpoints.
 * Pages redirect from the layouts ((app)/+layout.server.ts, white-label layout);
 * everything else that isn't allowed is refused here.
 */
export const handleMfaRequirement: Handle = async ({ event, resolve }) => {
	const user = event.locals.user;
	if (!user?.mfaSetupRequired || isAllowedWithoutMfa(event.url)) {
		return resolve(event);
	}

	const isPageRequest =
		(event.request.method === 'GET' || event.request.method === 'HEAD') &&
		!stripLocale(event.url.pathname).startsWith('/api/');
	if (isPageRequest) return resolve(event);

	return new Response(
		'Your organization requires two-factor authentication. Turn it on to continue.',
		{ status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } }
	);
};
