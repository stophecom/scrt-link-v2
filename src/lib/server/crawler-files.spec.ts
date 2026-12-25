import { describe, expect, it } from 'vitest';

import { getComparisons } from '#lib/data/comparisons/index.ts';
import { locales } from '#lib/paraglide/runtime.js';

import { GET as getRobots } from '../../routes/robots.txt/+server';
import { GET as getSitemap } from '../../routes/sitemap.xml/+server';
import { buildLlmsTxt } from './docs/llms';

const ORIGIN = 'https://scrt.link';

describe('robots.txt', () => {
	it('allows the OpenAPI spec that /llms.txt links to, and keeps the rest of the API out', async () => {
		const response = await getRobots({} as Parameters<typeof getRobots>[0]);
		const rules = (await response.text()).split('\n');

		expect(rules).toContain('Allow: /api/v1/openapi.json');
		expect(rules).toContain('Disallow: /api/');
	});
});

describe('sitemap.xml', () => {
	it('lists localized homepages without a trailing slash, like their canonical', async () => {
		const response = await getSitemap({} as Parameters<typeof getSitemap>[0]);
		const xml = await response.text();
		const paths = [...xml.matchAll(/(?:href="|<loc>)([^"<]+)/g)].map(
			([, url]) => new URL(url).pathname
		);

		for (const locale of locales.filter((locale) => locale !== 'en')) {
			expect(paths).toContain(`/${locale}`);
		}
		expect(paths.filter((path) => path !== '/' && path.endsWith('/'))).toEqual([]);
	});
});

describe('llms.txt', () => {
	it('links the comparison overview and every published comparison', async () => {
		const text = await buildLlmsTxt(ORIGIN);

		expect(text).toContain(`](${ORIGIN}/alternatives)`);
		for (const { slug } of getComparisons()) {
			expect(text).toContain(`](${ORIGIN}/alternatives/${slug})`);
		}
	});
});
