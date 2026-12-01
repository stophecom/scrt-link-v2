import { describe, expect, test } from 'vitest';

import { buildPublicImageKey, getPublicImageExtension, isAssetKeyAllowed } from './public-files';

const USER = '0b9f4a52-0000-4000-8000-000000000001';
const OTHER = '0b9f4a52-0000-4000-8000-000000000002';

describe('buildPublicImageKey', () => {
	test('places the upload under the uploader prefix with a fresh name', () => {
		const key = buildPublicImageKey(USER, 'image/png');

		expect(key).toMatch(new RegExp(`^${USER}/[0-9a-f-]{36}\\.png$`));
	});

	test('never reuses a key — an upload cannot land on an existing object', () => {
		expect(buildPublicImageKey(USER, 'image/png')).not.toBe(buildPublicImageKey(USER, 'image/png'));
	});

	test('refuses types that are not images', () => {
		expect(buildPublicImageKey(USER, 'text/html')).toBeNull();
		expect(buildPublicImageKey(USER, 'application/javascript')).toBeNull();
		expect(buildPublicImageKey(USER, '')).toBeNull();
	});
});

describe('getPublicImageExtension', () => {
	test('maps common image types, case-insensitively', () => {
		expect(getPublicImageExtension('image/jpeg')).toBe('jpg');
		expect(getPublicImageExtension('IMAGE/SVG+XML')).toBe('svg');
		expect(getPublicImageExtension('image/vnd.microsoft.icon')).toBe('ico');
	});

	test('refuses unknown image subtypes', () => {
		expect(getPublicImageExtension('image/x-made-up')).toBeNull();
	});
});

describe('isAssetKeyAllowed', () => {
	test('allows leaving the field out or clearing it', () => {
		expect(isAssetKeyAllowed({ key: undefined, existingKey: 'a.png', userId: USER })).toBe(true);
		expect(isAssetKeyAllowed({ key: null, existingKey: 'a.png', userId: USER })).toBe(true);
		expect(isAssetKeyAllowed({ key: '', existingKey: 'a.png', userId: USER })).toBe(true);
	});

	test('allows an unchanged key, including legacy flat keys and other admins uploads', () => {
		expect(isAssetKeyAllowed({ key: 'legacy.png', existingKey: 'legacy.png', userId: USER })).toBe(
			true
		);
		expect(
			isAssetKeyAllowed({ key: `${OTHER}/x.png`, existingKey: `${OTHER}/x.png`, userId: USER })
		).toBe(true);
	});

	test("allows the caller's own fresh upload", () => {
		expect(isAssetKeyAllowed({ key: `${USER}/new.png`, existingKey: null, userId: USER })).toBe(
			true
		);
	});

	test("refuses pointing a site at someone else's or an arbitrary key", () => {
		expect(isAssetKeyAllowed({ key: `${OTHER}/x.png`, existingKey: null, userId: USER })).toBe(
			false
		);
		expect(isAssetKeyAllowed({ key: 'legacy.png', existingKey: 'mine.png', userId: USER })).toBe(
			false
		);
		// A prefix match must be a whole path segment, not a string prefix.
		expect(isAssetKeyAllowed({ key: `${USER}-evil/x.png`, existingKey: null, userId: USER })).toBe(
			false
		);
	});
});
