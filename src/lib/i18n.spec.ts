import { afterEach, describe, expect, it } from 'vitest';

import { baseLocale, type Locale, overwriteGetLocale } from '#lib/paraglide/runtime.js';

import { formatBytes } from './i18n';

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
