import { isRedirect, type Redirect } from '@sveltejs/kit';
import { describe, expect, test, vi } from 'vitest';

import { createS256CodeChallenge } from '#lib/server/google-oauth.ts';
import { makeEvent } from '#test/integration/event.ts';
import { dev } from '$app/env';

import { GET } from './+server';

const signIn = async () => {
	const { event, cookies } = makeEvent<Parameters<typeof GET>[0]>({
		url: 'http://localhost:5173/login/google'
	});
	const set = vi.spyOn(event.cookies, 'set');
	try {
		await GET(event);
	} catch (e) {
		if (isRedirect(e)) return { redirect: e as Redirect, cookies, set };
		throw e;
	}
	throw new Error('GET /login/google did not redirect.');
};

describe('Google sign-in redirect', () => {
	test('redirects to the Google consent screen with PKCE and the same scopes', async () => {
		const { redirect, cookies } = await signIn();

		expect(redirect.status).toBe(307);
		const url = new URL(redirect.location);
		expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			response_type: 'code',
			client_id: 'test-google-client-id',
			redirect_uri: 'https://localhost:5173/login/google/callback',
			state: cookies.get('google_oauth_state'),
			code_challenge_method: 'S256',
			code_challenge: await createS256CodeChallenge(cookies.get('google_code_verifier')!),
			scope: 'openid profile email'
		});
	});

	test('stores state and code verifier in short-lived, httpOnly, lax cookies', async () => {
		const { set, cookies } = await signIn();

		const options = { path: '/', httpOnly: true, secure: !dev, sameSite: 'lax', maxAge: 600 };
		expect(set).toHaveBeenCalledWith('google_oauth_state', expect.any(String), options);
		expect(set).toHaveBeenCalledWith('google_code_verifier', expect.any(String), options);
		// 32 random bytes, base64url without padding.
		expect(cookies.get('google_oauth_state')).toMatch(/^[\w-]{43}$/);
		expect(cookies.get('google_code_verifier')).toMatch(/^[\w-]{43}$/);
		expect(cookies.get('google_oauth_state')).not.toBe(cookies.get('google_code_verifier'));
	});

	test('the code challenge matches the RFC 7636 test vector', async () => {
		// RFC 7636 Appendix B.
		expect(await createS256CodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
			'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
		);
	});
});
