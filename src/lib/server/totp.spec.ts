import { describe, expect, test } from 'vitest';

import {
	createTOTPKeyURI,
	decodeBase32,
	encodeBase32,
	generateHOTP,
	generateTOTP,
	totpCounter,
	verifyHOTP
} from './totp';

const rfcKey = new TextEncoder().encode('12345678901234567890');

describe('RFC test vectors', () => {
	test('RFC 4226 appendix D (HOTP, 6 digits)', () => {
		const expected = [
			'755224',
			'287082',
			'359152',
			'969429',
			'338314',
			'254676',
			'287922',
			'162583',
			'399871',
			'520489'
		];
		expected.forEach((code, counter) => {
			expect(generateHOTP(rfcKey, counter, 6)).toBe(code);
			expect(verifyHOTP(rfcKey, counter, 6, code)).toBe(true);
		});
	});

	test('RFC 6238 appendix B (TOTP, SHA-1, 30 s, 8 digits)', () => {
		const vectors: [seconds: number, code: string][] = [
			[59, '94287082'],
			[1111111109, '07081804'],
			[1111111111, '14050471'],
			[1234567890, '89005924'],
			[2000000000, '69279037'],
			[20000000000, '65353130']
		];
		for (const [seconds, code] of vectors) {
			expect(generateTOTP(rfcKey, 30, 8, seconds * 1000)).toBe(code);
		}
	});
});

// Produced by @oslojs/otp 1.1.0 and @oslojs/encoding 1.1.0 (the libraries this module
// replaced) for the secret 0x01..0x14. Authenticators enrolled under the old code must
// keep working, and codes they show must keep being accepted.
describe('compatibility with @oslojs/otp', () => {
	const secret = new Uint8Array(20).map((_, i) => i + 1);
	const now = Date.UTC(2026, 11, 8, 12, 0, 0);

	test('same time step', () => {
		expect(totpCounter(30, now)).toBe(59891040);
	});

	test('codes match the old library (generateHOTP) both ways', () => {
		const oldCodes: [counter: number, code: string][] = [
			[59891039, '776476'],
			[59891040, '370177'],
			[59891041, '659235']
		];
		for (const [counter, code] of oldCodes) {
			// Old code accepted by the new verifier.
			expect(verifyHOTP(secret, counter, 6, code)).toBe(true);
			// New code identical to the old one, so the old verifier (a comparison with its
			// own generateHOTP) accepts it too.
			expect(generateHOTP(secret, counter, 6)).toBe(code);
		}
		expect(generateTOTP(secret, 30, 6, now)).toBe('370177');
	});

	test('the key URI is byte-identical to createTOTPKeyURI', () => {
		expect(createTOTPKeyURI('scrt.link', 'jane.doe+mfa@example.com', secret, 30, 6)).toBe(
			'otpauth://totp/scrt.link:jane.doe%2Bmfa%40example.com?issuer=scrt.link&algorithm=SHA1&secret=AEBAGBAFAYDQQCIKBMGA2DQPCAIREEYU&period=30&digits=6'
		);
	});

	test('the base32 secret matches encodeBase32UpperCaseNoPadding', () => {
		expect(encodeBase32(secret)).toBe('AEBAGBAFAYDQQCIKBMGA2DQPCAIREEYU');
	});
});

describe('verifyHOTP', () => {
	test('rejects wrong, short, long and non-digit codes', () => {
		const code = generateHOTP(rfcKey, 1, 6);
		expect(verifyHOTP(rfcKey, 2, 6, code)).toBe(false);
		expect(verifyHOTP(rfcKey, 1, 6, code.slice(1))).toBe(false);
		expect(verifyHOTP(rfcKey, 1, 6, `${code}0`)).toBe(false);
		expect(verifyHOTP(rfcKey, 1, 6, 'abcdef')).toBe(false);
		expect(verifyHOTP(rfcKey, 1, 6, '')).toBe(false);
	});

	test('rejects invalid parameters', () => {
		expect(() => generateHOTP(rfcKey, -1, 6)).toThrow();
		expect(() => generateHOTP(rfcKey, 1.5, 6)).toThrow();
		expect(() => generateHOTP(rfcKey, 1, 5)).toThrow();
		expect(() => generateHOTP(rfcKey, 1, 9)).toThrow();
	});
});

describe('base32 (RFC 4648 §10 vectors)', () => {
	const vectors: [string, string][] = [
		['', ''],
		['f', 'MY'],
		['fo', 'MZXQ'],
		['foo', 'MZXW6'],
		['foob', 'MZXW6YQ'],
		['fooba', 'MZXW6YTB'],
		['foobar', 'MZXW6YTBOI']
	];

	test('encodes without padding and decodes with or without it, in either case', () => {
		for (const [plain, encoded] of vectors) {
			const bytes = new TextEncoder().encode(plain);
			expect(encodeBase32(bytes)).toBe(encoded);
			expect(decodeBase32(encoded)).toEqual(bytes);
			expect(decodeBase32(encoded.toLowerCase())).toEqual(bytes);
		}
		expect(decodeBase32('MZXW6YQ=')).toEqual(new TextEncoder().encode('foob'));
	});

	test('rejects characters outside the alphabet', () => {
		expect(() => decodeBase32('MZXW1')).toThrow();
	});

	test('rejects lengths and trailing bits that no encoder produces', () => {
		expect(() => decodeBase32('A')).toThrow();
		expect(() => decodeBase32('MZX')).toThrow();
		expect(() => decodeBase32('MZXW6Y')).toThrow();
		// 'MZ' is 'f'; 'M3' has the same first byte but non-zero leftover bits.
		expect(() => decodeBase32('M3')).toThrow();
	});
});
