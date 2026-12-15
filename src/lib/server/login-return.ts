// Where a sign-in continues when a flow sent the person to log in first. Server-only.
//
// Used by the OAuth consent page (/oauth/authorize): a chat app's "connect" opens it, the
// person signs in (password, Google, two-factor), and lands back on the consent page.
// Kept in a short-lived cookie because the login flow spans several pages.

import type { Cookies } from '@sveltejs/kit';

import { getSafeReturnPath, withReturnPath } from '#lib/return-path.ts';
import { dev } from '$app/env';

const COOKIE = 'login-return';
const MAX_AGE_SECONDS = 15 * 60;

// Only flows listed here can be returned to, so the cookie can't become an open redirect
// or send someone to an unexpected page after sign-in.
const ALLOWED_PREFIXES = ['/oauth/authorize?'];

const isAllowed = (path: string) => ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix));

/** Remembers `path` as the place to continue after the next sign-in. */
export const setLoginReturn = (cookies: Cookies, path: string) => {
	if (!isAllowed(path)) return;
	cookies.set(COOKIE, path, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: !dev,
		maxAge: MAX_AGE_SECONDS
	});
};

/** Reads and clears the remembered path. Null when there is none or it isn't allowed. */
export const takeLoginReturn = (cookies: Cookies) => {
	const value = cookies.get(COOKIE);
	if (!value) return null;
	cookies.delete(COOKIE, { path: '/' });
	const path = getSafeReturnPath(value);
	return path && isAllowed(path) ? path : null;
};

/**
 * Where sign-in continues: the remembered flow, else `fallback`. Accounts without
 * encryption still set it up first (/encryption), then go on to the remembered flow.
 */
export const postLoginPath = (cookies: Cookies, fallback: string) => {
	const path = takeLoginReturn(cookies);
	if (!path) return fallback;
	return fallback === '/encryption' ? withReturnPath('/encryption', path) : path;
};
