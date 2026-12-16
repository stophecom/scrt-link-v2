import type { RequestEvent } from '@sveltejs/kit';

import * as auth from '#lib/server/auth.ts';
import { getGoogleOAuthCookies, setSignupTrackingCookie } from '#lib/server/cookies.ts';
import { exchangeGoogleAuthorizationCode, fetchGoogleUserInfo } from '#lib/server/google-oauth.ts';
import { postLoginPath } from '#lib/server/login-return.ts';
import {
	deleteSignupAttributionCookie,
	getSignupAttribution
} from '#lib/server/signup-attribution.ts';
import { createOrUpdateUser, welcomeNewUser } from '#lib/server/user.ts';

export async function GET(event: RequestEvent): Promise<Response> {
	const { state: storedState, codeVerifier } = getGoogleOAuthCookies(event);
	const code = event.url.searchParams.get('code');
	const state = event.url.searchParams.get('state');

	if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
		return new Response(null, {
			status: 400
		});
	}

	try {
		const accessToken = await exchangeGoogleAuthorizationCode(code, codeVerifier);
		const googleUser = await fetchGoogleUserInfo(accessToken);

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
			name: googleUser.name,
			signupAttribution: getSignupAttribution(event)
		});

		if (isNewUser) {
			// Signal the client to fire a one-off Plausible "Signup" event after redirect.
			setSignupTrackingCookie(event, 'google');
			deleteSignupAttributionCookie(event);
		}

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

		// A flow that sent the person to sign in (OAuth consent) continues after it.
		if (location !== '/set-password') location = postLoginPath(event.cookies, location);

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
		// GoogleOAuthError: invalid or reused authorization code, wrong client
		// credentials or redirect URI, or Google unreachable (see `cause`).
		console.error(e);
		return new Response(null, {
			status: 500
		});
	}
}
