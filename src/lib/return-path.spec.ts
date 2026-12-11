import { describe, expect, it } from 'vitest';

import { getSafeReturnPath, withReturnPath } from './return-path';

describe('getSafeReturnPath', () => {
	it('keeps same-origin paths with query and hash', () => {
		expect(getSafeReturnPath('/request')).toBe('/request');
		expect(getSafeReturnPath('/de/account/requests?tab=1#x')).toBe('/de/account/requests?tab=1#x');
	});

	it('rejects anything that could leave the origin', () => {
		expect(getSafeReturnPath('https://evil.com')).toBeNull();
		expect(getSafeReturnPath('//evil.com')).toBeNull();
		expect(getSafeReturnPath('/\\evil.com')).toBeNull();
		expect(getSafeReturnPath('/\tevil.com')).toBeNull();
		expect(getSafeReturnPath('javascript:alert(1)')).toBeNull();
		expect(getSafeReturnPath('request')).toBeNull();
	});

	it('rejects empty values', () => {
		expect(getSafeReturnPath('')).toBeNull();
		expect(getSafeReturnPath(null)).toBeNull();
		expect(getSafeReturnPath(undefined)).toBeNull();
	});

	it('round-trips through withReturnPath', () => {
		const href = withReturnPath('/encryption', '/request?a=1&b=2');
		const value = new URL(href, 'http://x').searchParams.get('return');
		expect(getSafeReturnPath(value)).toBe('/request?a=1&b=2');
	});
});
