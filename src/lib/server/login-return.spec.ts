import { describe, expect, test } from 'vitest';

import { createCookieJar } from '#test/integration/event.ts';

import { postLoginPath, setLoginReturn } from './login-return';

const CONSENT = '/oauth/authorize?client_id=mcp_x&state=1';

describe('postLoginPath', () => {
	test('continues to the remembered consent page once', () => {
		const { cookies } = createCookieJar();
		setLoginReturn(cookies, CONSENT);

		expect(postLoginPath(cookies, '/account/secrets')).toBe(CONSENT);
		expect(postLoginPath(cookies, '/account/secrets')).toBe('/account/secrets');
	});

	test('sets up encryption first when the account has none', () => {
		const { cookies } = createCookieJar();
		setLoginReturn(cookies, CONSENT);

		expect(postLoginPath(cookies, '/encryption')).toBe(
			`/encryption?return=${encodeURIComponent(CONSENT)}`
		);
	});

	test('ignores paths outside the allowed flows', () => {
		for (const value of [
			'/account/billing',
			'//evil.example/oauth/authorize?',
			'https://evil.example'
		]) {
			const { cookies } = createCookieJar({ 'login-return': value });
			setLoginReturn(cookies, value);
			expect(postLoginPath(cookies, '/account/secrets')).toBe('/account/secrets');
		}
	});
});
