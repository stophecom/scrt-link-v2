import type { RequestEvent } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';

import { setGoogleOAuthCookies } from '#lib/server/cookies.ts';
import {
	createGoogleAuthorizationUrl,
	generateOAuthSecret,
	GOOGLE_AUTHORIZATION_ORIGIN
} from '#lib/server/google-oauth.ts';

export async function GET(event: RequestEvent): Promise<Response> {
	const state = generateOAuthSecret();
	const codeVerifier = generateOAuthSecret();
	const url = await createGoogleAuthorizationUrl(state, codeVerifier);

	setGoogleOAuthCookies(event, state, codeVerifier);

	redirect(307, url.toString(), { external: [GOOGLE_AUTHORIZATION_ORIGIN] });
}
