import type { RequestEvent } from '@sveltejs/kit';
import { ArcticFetchError, OAuth2RequestError, type OAuth2Tokens } from 'arctic';

import * as auth from '#lib/server/auth.ts';
import { google } from '#lib/server/auth.ts';
import { getGoogleOAuthCookies, setSignupTrackingCookie } from '#lib/server/cookies.ts';
import { createOrUpdateUser, welcomeNewUser } from '#lib/server/user.ts';

export async function GET(event: RequestEvent): Promise<Response> {
	const { state: storedState, codeVerifier } = getGoogleOAuthCookies(event);
	const code = event.url.searchParams.get('code');
	const state = event.url.searchParams.get('state');

	let tokens: OAuth2Tokens;

	if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
		return new Response(null, {
			status: 400
		});
	}

	try {
		tokens = await google.validateAuthorizationCode(code, codeVerifier);
		const accessToken = tokens.accessToken();

		const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});
		if (!response.ok) {
			throw new Error(`Google userinfo request failed with status ${response.status}.`);
		}
		const googleUser: UserInfoResponse = await response.json();

		// Accounts are matched by email, so the email must be one Google verified:
		// anyone can put an arbitrary, unverified address on a Google account and
		// would otherwise be signed into the account that owns it.
		if (!googleUser.email || googleUser.email_verified !== true) {
			return new Response('Your Google account email is not verified.', { status: 403 });
		}

		// Create or update user
		const { userId, name, encryptionEnabled, passwordHash, isNewUser } = await createOrUpdateUser({
			email: googleUser.email,
			emailVerified: true,
			googleId: googleUser.sub,
			picture: googleUser.picture,
			name: googleUser.name
		});

		// Signal the client to fire a one-off Plausible "Signup" event after redirect.
		if (isNewUser) setSignupTrackingCookie(event, 'google');

		await welcomeNewUser({ email: googleUser.email, name, isNewUser });

		// Determine redirect based on encryption status
		let location = '/account/secrets';
		if (!encryptionEnabled && !passwordHash) {
			// OAuth user without password — need to set password before encryption setup
			location = '/set-password';
		} else if (!encryptionEnabled) {
			// Has password but no encryption — go to encryption setup
			location = '/encryption';
		} else if (encryptionEnabled) {
			// Encryption enabled — need to unlock MK with password
			location = '/encryption';
		}

		// With two-factor authentication on, Google is the first factor only.
		const { mfaRequired } = await auth.createSession(event, userId, { next: location });
		if (mfaRequired) location = '/login/mfa';

		return new Response(null, {
			status: 302,
			headers: {
				Location: location
			}
		});
	} catch (e) {
		if (e instanceof OAuth2RequestError) {
			// Invalid authorization code, credentials, or redirect URI
			const code = e.code;
			console.error(code);
		}
		if (e instanceof ArcticFetchError) {
			// Failed to call `fetch()`
			const cause = e.cause;
			console.error(cause);
		}
		console.error(e);
		return new Response(null, {
			status: 500
		});
	}
}

export interface UserInfoResponse {
	sub: string; // Unique identifier for the user (subject)
	name?: string; // Full name of the user
	given_name?: string; // First name of the user
	family_name?: string; // Last name of the user
	picture?: string; // URL to the user's profile picture
	email: string;
	email_verified?: boolean;
}
