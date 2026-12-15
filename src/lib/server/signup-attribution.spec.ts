import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, test, vi } from 'vitest';

import { makeEvent } from '#test/integration/event.ts';

import {
	getSignupAttribution,
	handleSignupAttribution,
	parseSignupAttribution,
	SIGNUP_ATTRIBUTION_COOKIE
} from './signup-attribution.ts';

const AD_URL =
	'http://localhost:5173/?utm_source=google&utm_medium=cpc&utm_campaign=secure-file-sharing&utm_term=secret+sharing&utm_content=ag1&utm_id=123';

describe('parseSignupAttribution', () => {
	test('keeps source, medium, campaign and term, and drops other parameters', () => {
		expect(parseSignupAttribution(new URL(AD_URL))).toEqual({
			source: 'google',
			medium: 'cpc',
			campaign: 'secure-file-sharing',
			term: 'secret sharing'
		});
	});

	test('returns null without utm_source', () => {
		expect(parseSignupAttribution(new URL('http://localhost/?utm_campaign=x'))).toBeNull();
		expect(parseSignupAttribution(new URL('http://localhost/?utm_source=%20%20'))).toBeNull();
	});

	test('strips control characters and truncates long values', () => {
		const url = new URL('http://localhost/');
		url.searchParams.set('utm_source', 'goo\ngle');
		url.searchParams.set('utm_campaign', 'x'.repeat(500));
		expect(parseSignupAttribution(url)).toEqual({ source: 'google', campaign: 'x'.repeat(100) });
	});
});

describe('getSignupAttribution', () => {
	const read = (value: string) =>
		getSignupAttribution(makeEvent({ cookies: { [SIGNUP_ATTRIBUTION_COOKIE]: value } }).event);

	test('reads a valid cookie and ignores unknown keys', () => {
		expect(read(JSON.stringify({ source: 'google', medium: 'cpc', userId: 'x' }))).toEqual({
			source: 'google',
			medium: 'cpc'
		});
	});

	test('ignores a tampered or malformed cookie', () => {
		expect(read('not json')).toBeUndefined();
		expect(read(JSON.stringify(['google']))).toBeUndefined();
		expect(read(JSON.stringify({ source: 42 }))).toBeUndefined();
	});

	test('returns undefined without a cookie', () => {
		expect(getSignupAttribution(makeEvent().event)).toBeUndefined();
	});
});

describe('handleSignupAttribution', () => {
	const run = (init: Parameters<typeof makeEvent>[0]) => {
		const { event, cookies } = makeEvent<RequestEvent>(init);
		const resolve = vi.fn(async () => new Response('ok'));
		return { cookies, resolve, result: handleSignupAttribution({ event, resolve }) };
	};

	test('stores the campaign of a signed-out visitor in a cookie', async () => {
		const { cookies, resolve, result } = run({ url: AD_URL });
		await result;
		expect(resolve).toHaveBeenCalledOnce();
		expect(JSON.parse(cookies.get(SIGNUP_ATTRIBUTION_COOKIE)!)).toEqual({
			source: 'google',
			medium: 'cpc',
			campaign: 'secure-file-sharing',
			term: 'secret sharing'
		});
	});

	test('keeps the first campaign of the visit', async () => {
		const first = JSON.stringify({ source: 'newsletter' });
		const { cookies } = run({ url: AD_URL, cookies: { [SIGNUP_ATTRIBUTION_COOKIE]: first } });
		expect(cookies.get(SIGNUP_ATTRIBUTION_COOKIE)).toBe(first);
	});

	test('sets nothing for signed-in users, white-label hosts or plain visits', async () => {
		const signedIn = run({
			url: AD_URL,
			locals: { user: { id: 'u1' } as App.Locals['user'] }
		});
		const whiteLabel = run({ url: AD_URL.replace('localhost:5173', 'secrets.example.test') });
		const plain = run({ url: 'http://localhost:5173/pricing' });

		for (const { cookies } of [signedIn, whiteLabel, plain]) {
			expect(cookies.has(SIGNUP_ATTRIBUTION_COOKIE)).toBe(false);
		}
	});
});
