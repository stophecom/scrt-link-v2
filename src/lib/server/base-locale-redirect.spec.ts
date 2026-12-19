import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, test, vi } from 'vitest';

import { makeEvent } from '#test/integration/event.ts';

import { getBaseLocaleRedirect, handleBaseLocaleRedirect } from './base-locale-redirect.ts';

const redirectFor = (path: string) => getBaseLocaleRedirect(new URL(`https://scrt.link${path}`));

describe('getBaseLocaleRedirect', () => {
	test('strips the base-locale prefix and keeps the query', () => {
		expect(redirectFor('/en')).toBe('/');
		expect(redirectFor('/en/')).toBe('/');
		expect(redirectFor('/en/pricing')).toBe('/pricing');
		expect(redirectFor('/en/blog/some-post?utm_source=x')).toBe('/blog/some-post?utm_source=x');
	});

	test('leaves other paths alone', () => {
		expect(redirectFor('/')).toBeNull();
		expect(redirectFor('/pricing')).toBeNull();
		expect(redirectFor('/de/pricing')).toBeNull();
		// Routes that merely start with "en".
		expect(redirectFor('/encryption')).toBeNull();
		expect(redirectFor('/enterprise')).toBeNull();
	});
});

describe('handleBaseLocaleRedirect', () => {
	const run = (init: Parameters<typeof makeEvent>[0]) => {
		const { event } = makeEvent<RequestEvent>(init);
		const resolve = vi.fn(async () => new Response('ok'));
		return { resolve, result: handleBaseLocaleRedirect({ event, resolve }) };
	};

	test('301-redirects a page load of /en/...', async () => {
		const { resolve, result } = run({ url: 'https://scrt.link/en/faq?x=1' });
		const response = await result;
		expect(resolve).not.toHaveBeenCalled();
		expect(response.status).toBe(301);
		expect(response.headers.get('location')).toBe('/faq?x=1');
	});

	test('passes form posts through, so they are not turned into GETs', async () => {
		const { resolve, result } = run({ url: 'https://scrt.link/en/contact', form: { a: 'b' } });
		await result;
		expect(resolve).toHaveBeenCalledOnce();
	});

	test('passes unprefixed URLs through', async () => {
		const { resolve, result } = run({ url: 'https://scrt.link/pricing' });
		await result;
		expect(resolve).toHaveBeenCalledOnce();
	});
});
