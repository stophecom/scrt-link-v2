import { describe, expect, test } from 'vitest';

import {
	currentTotpCounter,
	decryptTotpSecret,
	encryptTotpSecret,
	generateBackupCode,
	LOCK_THRESHOLD,
	lockDurationMs,
	matchTotpCounter,
	normalizeBackupCode,
	safeNextPath,
	TOTP_DIGITS
} from './mfa';
import { isAllowedWithoutMfa } from './mfa-guard';
import { generateHOTP } from './totp';

const secret = new Uint8Array(20).map((_, i) => i + 1);
const now = Date.UTC(2026, 11, 8, 12, 0, 0);
const codeAt = (counter: number) => generateHOTP(secret, counter, TOTP_DIGITS);

describe('matchTotpCounter', () => {
	const current = currentTotpCounter(now);

	test('accepts the current code and one step either side (clock drift)', () => {
		expect(matchTotpCounter(secret, codeAt(current), 0, now)).toBe(current);
		expect(matchTotpCounter(secret, codeAt(current - 1), 0, now)).toBe(current - 1);
		expect(matchTotpCounter(secret, codeAt(current + 1), 0, now)).toBe(current + 1);
	});

	test('rejects codes further away', () => {
		expect(matchTotpCounter(secret, codeAt(current - 2), 0, now)).toBeNull();
		expect(matchTotpCounter(secret, codeAt(current + 2), 0, now)).toBeNull();
	});

	test('rejects a code whose time step was already used (replay)', () => {
		expect(matchTotpCounter(secret, codeAt(current), current, now)).toBeNull();
		expect(matchTotpCounter(secret, codeAt(current - 1), current - 1, now)).toBeNull();
		// A later code after an earlier one is still fine.
		expect(matchTotpCounter(secret, codeAt(current + 1), current, now)).toBe(current + 1);
	});

	test('rejects malformed input', () => {
		expect(matchTotpCounter(secret, '12345', 0, now)).toBeNull();
		expect(matchTotpCounter(secret, 'abcdef', 0, now)).toBeNull();
	});
});

describe('backup codes', () => {
	test('are 10 Crockford base32 characters, grouped in two', () => {
		const code = generateBackupCode();
		expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
	});

	test('are normalized from what people type', () => {
		expect(normalizeBackupCode(' abcde-fghjk ')).toBe('ABCDEFGHJK');
		// Look-alikes read as digits.
		expect(normalizeBackupCode('O0IL1-xxxxx')).toBe('00111XXXXX');
	});
});

describe('lockDurationMs', () => {
	test('no lock below the threshold', () => {
		expect(lockDurationMs(LOCK_THRESHOLD - 1)).toBeNull();
	});

	test('escalates and is capped at a day', () => {
		const first = lockDurationMs(LOCK_THRESHOLD)!;
		expect(first).toBe(15 * 60 * 1000);
		expect(lockDurationMs(LOCK_THRESHOLD + 5)).toBe(first * 2);
		expect(lockDurationMs(LOCK_THRESHOLD + 10)).toBe(first * 4);
		expect(lockDurationMs(LOCK_THRESHOLD + 500)).toBe(24 * 60 * 60 * 1000);
	});
});

describe('TOTP secret encryption', () => {
	test('round-trips for the same user', async () => {
		const stored = await encryptTotpSecret('user-a', secret);
		expect(stored).toMatch(/^v1:/);
		expect(await decryptTotpSecret('user-a', stored)).toEqual(secret);
	});

	test('decrypts a secret stored before the switch from @oslojs/encoding', async () => {
		// Encrypted with the old code under the MFA_ENCRYPTION_KEY of .env.test.
		const stored = 'v1:oKGio6Slpqeoqaqrmf299jVtOdUGwYBv4HN4CKSW6ktFl4CCP0gVLD8WJgceY7os';
		expect(await decryptTotpSecret('user-a', stored)).toEqual(secret);
	});

	test('rejects a stored secret that is not valid base64', async () => {
		const stored = await encryptTotpSecret('user-a', secret);
		await expect(decryptTotpSecret('user-a', `${stored}!`)).rejects.toThrow();
	});

	test('a ciphertext does not decrypt for another user', async () => {
		const stored = await encryptTotpSecret('user-a', secret);
		await expect(decryptTotpSecret('user-b', stored)).rejects.toThrow();
	});
});

describe('safeNextPath', () => {
	test('keeps same-site paths only', () => {
		expect(safeNextPath('/account/secrets')).toBe('/account/secrets');
		expect(safeNextPath('//evil.example')).toBe('/account');
		expect(safeNextPath('/\\evil.example')).toBe('/account');
		expect(safeNextPath('https://evil.example')).toBe('/account');
	});
});

describe('isAllowedWithoutMfa', () => {
	const allowed = (path: string) => isAllowedWithoutMfa(new URL(`http://localhost${path}`));

	test('allows the setup page, sign-in, encryption flows and signing out', () => {
		expect(allowed('/account/profile')).toBe(true);
		expect(allowed('/de/account/profile')).toBe(true);
		expect(allowed('/account/profile/__data.json')).toBe(true);
		expect(allowed('/login/mfa')).toBe(true);
		expect(allowed('/encryption')).toBe(true);
		expect(allowed('/account?/logout')).toBe(true);
	});

	test('blocks everything else', () => {
		expect(allowed('/')).toBe(false);
		expect(allowed('/account/secrets')).toBe(false);
		expect(allowed('/account?/createAPIToken')).toBe(false);
		expect(allowed('/account/profilex')).toBe(false);
		expect(allowed('/api/v1/files')).toBe(false);
	});
});
