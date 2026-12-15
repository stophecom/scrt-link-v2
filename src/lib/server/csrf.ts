// Cross-site form submission (CSRF) check for the server hooks (hooks.server.ts).
//
// It replaces SvelteKit's built-in check, which vite.config.ts turns off
// (`csrf.trustedOrigins: ['*']`): Kit 3 can't exempt single routes, and the OAuth token
// and revocation endpoints must accept form posts from other servers (OAuth requires
// `application/x-www-form-urlencoded`, and server-side clients send no Origin header).
// Same rule as Kit's `is_csrf_forbidden` otherwise.

import type { Handle } from '@sveltejs/kit/hooks';

// Content types a browser may send cross-site without a CORS preflight.
const FORM_CONTENT_TYPES = [
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain'
];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Endpoints that take form posts from other origins by design. They read no cookies, so
 * a forged cross-site request gains nothing: OAuth clients authenticate with the code,
 * PKCE verifier or token in the body.
 */
export const CSRF_EXEMPT_PATHS = new Set(['/oauth/token', '/oauth/revoke']);

const canSkipPreflight = (request: Request) => {
	const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
	return !contentType || FORM_CONTENT_TYPES.includes(contentType) || contentType === 'text/ping';
};

/** True for a cross-site form submission that must be refused. */
export const isCsrfForbidden = (request: Request, url: URL) =>
	!CSRF_EXEMPT_PATHS.has(url.pathname) &&
	MUTATING_METHODS.has(request.method) &&
	canSkipPreflight(request) &&
	request.headers.get('origin') !== url.origin;

/** Hook that refuses cross-site form submissions. `enabled: false` skips it (dev, debugging). */
export const createCsrfHandle =
	({ enabled }: { enabled: boolean }): Handle =>
	async ({ event, resolve }) => {
		if (enabled && isCsrfForbidden(event.request, event.url)) {
			const message = `Cross-site ${event.request.method} form submissions are forbidden`;
			return event.request.headers.get('accept') === 'application/json'
				? Response.json({ message }, { status: 403 })
				: new Response(message, { status: 403 });
		}
		return resolve(event);
	};

declare global {
	/** Build-time flag from vite.config.ts: false when CSRF_CHECK_ORIGIN=false. */
	const __CSRF_CHECK_ORIGIN__: boolean;
}
