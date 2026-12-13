// Google sign-in: OAuth 2.0 authorization code flow with PKCE (RFC 6749, RFC 7636).
// Runs only on the server (Node.js 24, Web Crypto and fetch). Replaces the deprecated
// `arctic` package and sends Google the same requests it did: the same authorization
// URL parameters, a token request authenticated with HTTP Basic, and the OpenID
// Connect userinfo endpoint for the profile.

import { binaryToBase64Url } from '@scrt-link/core';

import { getBaseUrl } from '#lib/constants.ts';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';

const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

/** The only host the sign-in route may redirect to (SvelteKit's `redirect` allow-list). */
export const GOOGLE_AUTHORIZATION_ORIGIN = new URL(AUTHORIZATION_ENDPOINT).origin;

const SCOPES = ['openid', 'profile', 'email'];

// A stalled Google request fails the sign-in instead of holding the function open.
const REQUEST_TIMEOUT_MS = 10_000;

// Must match an authorized redirect URI of the OAuth client in Google Cloud Console.
const redirectUri = () => `${getBaseUrl()}/login/google/callback`;

/** A failed token exchange or userinfo request; `code` is Google's OAuth error code. */
export class GoogleOAuthError extends Error {
	constructor(
		message: string,
		readonly code?: string,
		options?: ErrorOptions
	) {
		super(message, options);
		this.name = 'GoogleOAuthError';
	}
}

/** The OpenID Connect userinfo claims Google returns for the requested scopes. */
export interface GoogleUserInfo {
	sub: string; // Stable Google account ID
	name?: string;
	given_name?: string;
	family_name?: string;
	picture?: string;
	email?: string;
	email_verified?: boolean;
}

// --- Authorization request ---

/**
 * Generate an unguessable value for the `state` parameter or a PKCE code verifier.
 * Returns 32 random bytes as base64url without padding (43 characters), the format
 * arctic used and RFC 7636 §4.1 allows for a code verifier.
 */
export function generateOAuthSecret(): string {
	return binaryToBase64Url(crypto.getRandomValues(new Uint8Array(32)).buffer);
}

/** PKCE S256 code challenge: base64url (no padding) of SHA-256 of the verifier's UTF-8 bytes. */
export async function createS256CodeChallenge(codeVerifier: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
	return binaryToBase64Url(digest);
}

/** The Google consent-screen URL the sign-in route redirects to. */
export async function createGoogleAuthorizationUrl(
	state: string,
	codeVerifier: string
): Promise<URL> {
	const url = new URL(AUTHORIZATION_ENDPOINT);
	url.searchParams.set('response_type', 'code');
	url.searchParams.set('client_id', GOOGLE_CLIENT_ID);
	url.searchParams.set('redirect_uri', redirectUri());
	url.searchParams.set('state', state);
	url.searchParams.set('code_challenge_method', 'S256');
	url.searchParams.set('code_challenge', await createS256CodeChallenge(codeVerifier));
	url.searchParams.set('scope', SCOPES.join(' '));
	return url;
}

// --- Token exchange and profile ---

/**
 * Exchange an authorization code for an access token, proving possession of the
 * PKCE code verifier. Throws GoogleOAuthError on any failure.
 */
export async function exchangeGoogleAuthorizationCode(
	code: string,
	codeVerifier: string
): Promise<string> {
	const body = new URLSearchParams({
		grant_type: 'authorization_code',
		code,
		redirect_uri: redirectUri(),
		code_verifier: codeVerifier
	});
	// Client authentication with HTTP Basic (RFC 6749 §2.3.1), as arctic sent it.
	const credentials = btoa(`${GOOGLE_CLIENT_ID}:${GOOGLE_CLIENT_SECRET}`);

	const data = await fetchJson(TOKEN_ENDPOINT, {
		method: 'POST',
		headers: {
			Authorization: `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded',
			Accept: 'application/json'
		},
		body
	});
	if (typeof data.access_token !== 'string') {
		throw new GoogleOAuthError('Google token response has no access_token.');
	}
	return data.access_token;
}

/** Fetch the signed-in Google account's profile with an access token. */
export async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
	const data = await fetchJson(USERINFO_ENDPOINT, {
		headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }
	});
	if (typeof data.sub !== 'string' || !data.sub) {
		throw new GoogleOAuthError('Google userinfo response has no sub.');
	}
	return data as unknown as GoogleUserInfo;
}

/**
 * Send a request and parse a JSON object response. An OAuth error body
 * (`{ error, error_description }`, RFC 6749 §5.2) or any non-2xx status becomes a
 * GoogleOAuthError, so a failed exchange can never be mistaken for a success.
 */
async function fetchJson(url: string, init: RequestInit): Promise<Record<string, unknown>> {
	let response: Response;
	try {
		response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	} catch (cause) {
		throw new GoogleOAuthError(`Request to ${url} failed.`, undefined, { cause });
	}

	let data: unknown;
	try {
		data = await response.json();
	} catch (cause) {
		throw new GoogleOAuthError(
			`${url} returned status ${response.status} without JSON.`,
			undefined,
			{
				cause
			}
		);
	}
	if (typeof data !== 'object' || data === null) {
		throw new GoogleOAuthError(`${url} returned an unexpected body.`);
	}

	const record = data as Record<string, unknown>;
	if (typeof record.error === 'string') {
		const description =
			typeof record.error_description === 'string' ? `: ${record.error_description}` : '';
		throw new GoogleOAuthError(`Google OAuth error ${record.error}${description}`, record.error);
	}
	if (!response.ok) {
		throw new GoogleOAuthError(`${url} returned status ${response.status}.`);
	}
	return record;
}
