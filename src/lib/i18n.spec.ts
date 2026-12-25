import { afterEach, describe, expect, it } from 'vitest';

import { baseLocale, type Locale, overwriteGetLocale } from '#lib/paraglide/runtime.js';

import { formatBytes, getAbsoluteLocalizedUrl, getLocalizedUrl } from './i18n';

const MB = 1000 ** 2;
const GB = 1000 ** 3;

const withLocale = (locale: Locale) => overwriteGetLocale(() => locale);

describe('formatBytes', () => {
	afterEach(() => withLocale(baseLocale));

	it('formats with English separators', () => {
		withLocale('en');
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(1500)).toBe('1.5 kB');
		expect(formatBytes(10 * MB)).toBe('10 MB');
		expect(formatBytes(100 * GB)).toBe('100 GB');
		expect(formatBytes(5.5 * GB)).toBe('5.5 GB');
	});

	it('formats with German separators', () => {
		withLocale('de');
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(1500)).toBe('1,5 kB');
		expect(formatBytes(10 * MB)).toBe('10 MB');
		expect(formatBytes(100 * GB)).toBe('100 GB');
		expect(formatBytes(5.5 * GB)).toBe('5,5 GB');
	});
});

describe('getLocalizedUrl', () => {
	it('has no trailing slash on localized homepages', () => {
		expect(getLocalizedUrl('/', 'de')).toBe('/de');
		expect(getLocalizedUrl('/?a=1', 'de')).toBe('/de?a=1');
		expect(getAbsoluteLocalizedUrl('https://scrt.link', '/', 'zh-CN')).toBe(
			'https://scrt.link/zh-CN'
		);
	});

	it('leaves the base homepage and other pages alone', () => {
		expect(getLocalizedUrl('/', 'en')).toBe('/');
		expect(getLocalizedUrl('/pricing', 'en')).toBe('/pricing');
		expect(getLocalizedUrl('/pricing?a=1', 'de')).toBe('/de/pricing?a=1');
	});
});
