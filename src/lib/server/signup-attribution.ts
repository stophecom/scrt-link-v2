// Signup attribution: records which campaign (utm_* parameters) a new account came
// from, without any ad-network script, click ID or visitor ID. Runs on the server
// (SvelteKit hooks and signup handlers).
//
// The campaign is kept in a first-party session cookie from the landing page until
// signup, then copied once onto `user.signupAttribution`. Only same-visit signups
// are attributed: the cookie has no expiry, so it ends with the browser session.

import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';

import { isOriginalHostname } from '#lib/app-routing.ts';
import { dev } from '$app/env';

import type { SignupAttribution } from './db/schema.ts';

export const SIGNUP_ATTRIBUTION_COOKIE = 'signup-attribution';

// Values are labels like "google" or "secure-file-sharing-ch"; anything longer is noise.
const MAX_VALUE_LENGTH = 100;

const PARAMS = {
	source: 'utm_source',
	medium: 'utm_medium',
	campaign: 'utm_campaign',
	term: 'utm_term'
} as const satisfies Record<keyof SignupAttribution, string>;

// --- Parsing ---

const clean = (value: unknown): string | undefined => {
	if (typeof value !== 'string') return undefined;
	// Strip control characters: the values end up in reports and CSV exports.
	// eslint-disable-next-line no-control-regex
	const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
	return cleaned ? cleaned.slice(0, MAX_VALUE_LENGTH) : undefined;
};

const fromRecord = (get: (key: keyof SignupAttribution) => unknown): SignupAttribution | null => {
	const source = clean(get('source'));
	// utm_source is what tells campaigns apart; without it the rest means little.
	if (!source) return null;

	const attribution: SignupAttribution = { source };
	for (const key of ['medium', 'campaign', 'term'] as const) {
		const value = clean(get(key));
		if (value) attribution[key] = value;
	}
	return attribution;
};

/** Reads utm_source, utm_medium, utm_campaign and utm_term from a URL. Null without utm_source. */
export function parseSignupAttribution(url: URL): SignupAttribution | null {
	return fromRecord((key) => url.searchParams.get(PARAMS[key]));
}

// --- Cookie ---

/**
 * Returns the campaign stored for this visit, or undefined. The cookie is client
 * controlled, so its JSON is validated and cleaned like the URL parameters.
 */
export function getSignupAttribution(event: RequestEvent): SignupAttribution | undefined {
	const raw = event.cookies.get(SIGNUP_ATTRIBUTION_COOKIE);
	if (!raw) return undefined;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return undefined;
		const record = parsed as Record<string, unknown>;
		return fromRecord((key) => record[key]) ?? undefined;
	} catch {
		return undefined;
	}
}

/** Deletes the campaign cookie once the signup it was kept for has happened. */
export function deleteSignupAttributionCookie(event: RequestEvent) {
	event.cookies.delete(SIGNUP_ATTRIBUTION_COOKIE, { path: '/' });
}

// --- Hook ---

/**
 * Stores the landing page's utm_* parameters in a session cookie for visitors who
 * are not signed in. The first campaign of the visit wins. Must run after the auth
 * handle (it reads `locals.user`).
 */
export const handleSignupAttribution: Handle = ({ event, resolve }) => {
	if (
		!event.locals.user &&
		isOriginalHostname(event.url.hostname) &&
		!event.cookies.get(SIGNUP_ATTRIBUTION_COOKIE)
	) {
		const attribution = parseSignupAttribution(event.url);
		if (attribution) {
			// No maxAge: a session cookie, gone when the browser closes.
			// `lax` so it is sent on the top-level redirect back from Google sign-in.
			event.cookies.set(SIGNUP_ATTRIBUTION_COOKIE, JSON.stringify(attribution), {
				path: '/',
				httpOnly: true,
				secure: !dev,
				sameSite: 'lax'
			});
		}
	}
	return resolve(event);
};
