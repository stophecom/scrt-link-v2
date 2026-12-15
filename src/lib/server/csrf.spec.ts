import { describe, expect, test } from 'vitest';

import { isCsrfForbidden } from './csrf';

const ORIGIN = 'https://scrt.link';

const check = (
	path: string,
	{
		method = 'POST',
		contentType = 'application/x-www-form-urlencoded',
		origin
	}: { method?: string; contentType?: string | null; origin?: string | null } = {}
) => {
	const headers = new Headers();
	if (contentType) headers.set('content-type', contentType);
	if (origin) headers.set('origin', origin);
	const url = new URL(path, ORIGIN);
	const body = method === 'GET' ? undefined : 'x=1';
	return isCsrfForbidden(new Request(url, { method, headers, body }), url);
};

describe('isCsrfForbidden', () => {
	test('refuses cross-site and origin-less form posts, like SvelteKit', () => {
		expect(check('/login?/password', { origin: 'https://evil.example' })).toBe(true);
		expect(check('/login?/password', { origin: null })).toBe(true);
		expect(
			check('/account', { contentType: 'multipart/form-data; boundary=x', origin: null })
		).toBe(true);
		expect(check('/account', { contentType: 'text/plain', origin: 'https://evil.example' })).toBe(
			true
		);
		expect(check('/account', { contentType: null, origin: 'https://evil.example' })).toBe(true);
		expect(check('/account', { method: 'DELETE', origin: 'https://evil.example' })).toBe(true);
	});

	test('allows same-origin posts, reads, and preflighted content types', () => {
		expect(check('/login?/password', { origin: ORIGIN })).toBe(false);
		expect(check('/account', { method: 'GET', origin: 'https://evil.example' })).toBe(false);
		expect(check('/api/mcp', { contentType: 'application/json', origin: null })).toBe(false);
	});

	test('exempts only the OAuth token and revocation endpoints', () => {
		expect(check('/oauth/token', { origin: null })).toBe(false);
		expect(check('/oauth/revoke', { origin: 'https://claude.ai' })).toBe(false);
		expect(check('/oauth/authorize', { origin: 'https://evil.example' })).toBe(true);
		expect(check('/oauth/token/x', { origin: null })).toBe(true);
		expect(check('/de/oauth/token', { origin: null })).toBe(true);
	});
});
