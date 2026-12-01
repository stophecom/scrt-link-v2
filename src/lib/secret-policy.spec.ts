import { describe, expect, test } from 'vitest';

import { SecretType } from '$lib/data/enums';

import {
	getSafeRedirectUrl,
	isRedirectAllowed,
	isSecretServedFrom,
	isSecretTypeAllowed
} from './secret-policy';

const limits = {
	[SecretType.TEXT]: 150,
	[SecretType.FILE]: 1024,
	[SecretType.REDIRECT]: false,
	[SecretType.SNAP]: false,
	[SecretType.NEOGRAM]: true
};

describe('isSecretTypeAllowed', () => {
	test('allows types the plan grants', () => {
		expect(isSecretTypeAllowed({ secretType: SecretType.TEXT, limits })).toBe(true);
		expect(isSecretTypeAllowed({ secretType: SecretType.FILE, limits })).toBe(true);
		expect(isSecretTypeAllowed({ secretType: SecretType.NEOGRAM, limits })).toBe(true);
	});

	test('rejects types the plan withholds', () => {
		expect(isSecretTypeAllowed({ secretType: SecretType.REDIRECT, limits })).toBe(false);
		expect(isSecretTypeAllowed({ secretType: SecretType.SNAP, limits })).toBe(false);
	});

	test('rejects a type missing from the limits', () => {
		expect(isSecretTypeAllowed({ secretType: SecretType.REDIRECT, limits: {} })).toBe(false);
	});

	test("on a white-label site, rejects types the tenant didn't enable", () => {
		expect(
			isSecretTypeAllowed({
				secretType: SecretType.FILE,
				limits,
				enabledSecretTypes: [SecretType.TEXT]
			})
		).toBe(false);
	});

	test('on a white-label site, the plan still has to allow the type', () => {
		expect(
			isSecretTypeAllowed({
				secretType: SecretType.REDIRECT,
				limits,
				enabledSecretTypes: [SecretType.TEXT, SecretType.REDIRECT]
			})
		).toBe(false);
	});
});

describe('isSecretServedFrom', () => {
	test('main-app secrets are served on the main app', () => {
		expect(isSecretServedFrom(null, null)).toBe(true);
		expect(isSecretServedFrom(undefined, null)).toBe(true);
	});

	test('a tenant secret is served on its own tenant', () => {
		expect(isSecretServedFrom('site-a', 'site-a')).toBe(true);
	});

	test('a main-app secret is not served on a tenant — the cross-origin redirect path', () => {
		expect(isSecretServedFrom(null, 'site-a')).toBe(false);
	});

	test('a tenant secret is not served on the main app or another tenant', () => {
		expect(isSecretServedFrom('site-a', null)).toBe(false);
		expect(isSecretServedFrom('site-a', 'site-b')).toBe(false);
	});
});

describe('getSafeRedirectUrl', () => {
	test('follows absolute http(s) URLs', () => {
		expect(getSafeRedirectUrl('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
		expect(getSafeRedirectUrl('http://example.com')).toBe('http://example.com/');
		expect(getSafeRedirectUrl('  https://example.com  ')).toBe('https://example.com/');
	});

	test('refuses script and data URLs', () => {
		expect(getSafeRedirectUrl('javascript:alert(1)')).toBeNull();
		expect(getSafeRedirectUrl('JavaScript:alert(1)')).toBeNull();
		expect(getSafeRedirectUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
	});

	test('refuses relative paths and other schemes', () => {
		expect(getSafeRedirectUrl('example.com')).toBeNull();
		expect(getSafeRedirectUrl('/account')).toBeNull();
		expect(getSafeRedirectUrl('ftp://example.com')).toBeNull();
		expect(getSafeRedirectUrl('')).toBeNull();
	});
});

describe('isRedirectAllowed', () => {
	test('the main app always follows redirects', () => {
		expect(isRedirectAllowed(undefined)).toBe(true);
		expect(isRedirectAllowed(null)).toBe(true);
	});

	test('a tenant follows redirects only if it enabled the type', () => {
		expect(isRedirectAllowed([SecretType.TEXT])).toBe(false);
		expect(isRedirectAllowed([SecretType.TEXT, SecretType.REDIRECT])).toBe(true);
	});
});
