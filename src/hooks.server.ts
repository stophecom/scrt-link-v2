import { type Handle, sequence } from '@sveltejs/kit/hooks';
import { createGuardHook } from 'svelte-guard';

import { isOriginalHostname } from '#lib/app-routing.ts';
import { ThemeOptions } from '#lib/data/enums.ts';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import * as auth from '#lib/server/auth.js';
import { handleBaseLocaleRedirect } from '#lib/server/base-locale-redirect.ts';
import { createCsrfHandle } from '#lib/server/csrf.ts';
import { handleMfaRequirement } from '#lib/server/mfa-guard.ts';
import { applyFrameHeaders } from '#lib/server/security-headers.ts';
import { handleSignupAttribution } from '#lib/server/signup-attribution.ts';
import { getWhiteLabelSiteByHost } from '#lib/server/whiteLabelSite.ts';
import { dev } from '$app/env';

// Route guards: each `-guard.ts` covers its own route directory and everything nested
// under it, parent guard first. A guard that returns false gets the default 403; guards
// that should redirect throw `redirect()` themselves. svelte-guard throws on a `-guard`
// file without a `guard` export, so a typo fails closed instead of leaving a route open.
// The glob lists every extension svelte-guard accepts: a guard file it misses is never
// imported, and its route silently loses that check.
const guards = import.meta.glob('./routes/**/-guard.{ts,js,mts,cts,mjs,cjs}');
export const handleGuards = createGuardHook(guards);

export const handleAuth: Handle = async ({ event, resolve }) => {
	const sessionToken = event.cookies.get(auth.sessionCookieName);
	if (!sessionToken) {
		event.locals.user = null;
		event.locals.session = null;
		event.locals.effectiveTier = null;
		return resolve(event);
	}

	const { session, user, effectiveTier } = await auth.validateSessionToken(sessionToken);
	if (session) {
		auth.setSessionTokenCookie(event, sessionToken, session.expiresAt);
	} else {
		auth.deleteSessionTokenCookie(event);
	}

	event.locals.user = user;
	event.locals.session = session;
	event.locals.effectiveTier = effectiveTier;

	return resolve(event);
};

// creating a handle to use the paraglide middleware
const paraglideHandle: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		// `event.request` is read-only in SvelteKit 3: pass the de-localized request in a
		// copy of the event (`locals` is shared by reference, so later handles still see it).
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) => {
					return html.replace('%lang%', locale);
				}
			}
		);
	});

const handleWhiteLabelSite: Handle = async ({ event, resolve }) => {
	const hostname = event.url.hostname;

	// Determine the domain to look up:
	// - Custom domain request: use the hostname itself
	// - Preview route (/white-label/[domain]/...): use the route param
	// - All other app routes (e.g. /account/white-label/edit/[domain]): don't set whiteLabelSite
	let domain: string | null = null;
	if (!isOriginalHostname(hostname)) {
		domain = hostname;
	} else if (event.route.id?.startsWith('/white-label/[domain]')) {
		domain = event.params.domain ?? null;
	}

	event.locals.whiteLabelSite = domain ? ((await getWhiteLabelSiteByHost(domain)) ?? null) : null;
	return resolve(event);
};

type ThemeVars = { primary: string; primaryFg: string; accent: string };
type Theme = { light: ThemeVars; dark: ThemeVars };

const THEME_MAP: Record<ThemeOptions, Theme> = {
	[ThemeOptions.NAVY]: {
		light: { primary: '#1a2942', primaryFg: '#ffffff', accent: '#d92f2f' },
		// Matches --primary in app.css. Dark text: white on a blue this light fails WCAG
		// contrast, and a darker blue fails as text on the dark background.
		dark: { primary: '#6990c3', primaryFg: '#0c121d', accent: '#e85555' }
	},
	[ThemeOptions.PINK]: {
		light: { primary: '#e60077', primaryFg: '#ffffff', accent: '#2c1b55' },
		dark: { primary: '#ff3d96', primaryFg: '#ffffff', accent: '#f0e1ff' }
	},
	[ThemeOptions.PURPLE]: {
		light: { primary: '#70379d', primaryFg: '#ffffff', accent: '#f59e0b' },
		dark: { primary: '#a04be2', primaryFg: '#ffffff', accent: '#fbbf24' }
	},
	[ThemeOptions.BLUE]: {
		light: { primary: '#2071c9', primaryFg: '#ffffff', accent: '#f97316' },
		dark: { primary: '#60a5fa', primaryFg: '#000000', accent: '#fb923c' }
	},
	[ThemeOptions.TEAL]: {
		light: { primary: '#076969', primaryFg: '#ffffff', accent: '#f97316' },
		dark: { primary: '#2dd4bf', primaryFg: '#003838', accent: '#fb923c' }
	}
};

function buildThemeStyle(theme: Theme): string {
	const l = theme.light;
	const d = theme.dark;
	return `<style>
		:root {
			--color-primary: ${l.primary};
			--color-primary-foreground: ${l.primaryFg};
			--color-accent: ${l.accent};
		}
		.dark {
			--color-primary: ${d.primary};
			--color-primary-foreground: ${d.primaryFg};
			--color-accent: ${d.accent};
		}
	</style>`;
}

const handleTheme: Handle = async ({ event, resolve }) => {
	// White-label sites inject their own theme via white-label/[domain]/+layout.svelte
	if (event.locals.whiteLabelSite) {
		return resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%THEME_CSS%', '')
		});
	}

	const themeOption =
		(event.locals.user?.preferences?.themeColor as ThemeOptions) ?? ThemeOptions.NAVY;
	const theme = THEME_MAP[themeOption] ?? THEME_MAP[ThemeOptions.NAVY];

	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%THEME_CSS%', buildThemeStyle(theme))
	});
};

const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set(
		'Permissions-Policy',
		'camera=(), microphone=(), geolocation=(), usb=(), payment=()'
	);

	// White-label pages may be embedded same-origin; everything else stays frame-denied.
	// `event.locals.whiteLabelSite` is populated by handleWhiteLabelSite during resolve().
	applyFrameHeaders(response.headers, Boolean(event.locals.whiteLabelSite));
	return response;
};

// Like SvelteKit's own check, off in development.
const handleCsrf = createCsrfHandle({ enabled: !dev && __CSRF_CHECK_ORIGIN__ });

export const handle: Handle = sequence(
	handleCsrf,
	handleSecurityHeaders,
	// Before auth: the redirect needs no session, so it skips the database round trip.
	handleBaseLocaleRedirect,
	handleAuth,
	handleMfaRequirement,
	handleSignupAttribution,
	handleWhiteLabelSite,
	handleGuards,
	paraglideHandle,
	handleTheme
);
