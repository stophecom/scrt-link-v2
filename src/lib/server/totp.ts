// HOTP (RFC 4226) and TOTP (RFC 6238) codes with HMAC-SHA1, base32 (RFC 4648) and
// `otpauth://` key URIs for authenticator apps.
// Runs on the server (Node.js 24, `node:crypto`); framework-free, so the e2e tests import it too.
//
// Compatibility: replaces @oslojs/otp 1.1.0 and @oslojs/encoding. Enrolled authenticators
// depend on the algorithm (SHA-1), digits, period and the secret's base32 form, and the
// key URI is built exactly as @oslojs/otp built it; totp.spec.ts pins all of this.

import { createHmac, timingSafeEqual } from 'node:crypto';

// --- HOTP / TOTP ---

/**
 * The HOTP code for `counter` (RFC 4226 §5.3): HMAC-SHA1 over the 8-byte big-endian
 * counter, dynamically truncated to `digits` decimal digits, zero-padded.
 */
export function generateHOTP(key: Uint8Array, counter: number, digits: number): string {
	if (!Number.isSafeInteger(counter) || counter < 0) {
		throw new RangeError('Counter must be a non-negative safe integer.');
	}
	if (!Number.isInteger(digits) || digits < 6 || digits > 8) {
		throw new RangeError('Digits must be between 6 and 8.');
	}
	const counterBytes = Buffer.alloc(8);
	counterBytes.writeBigUInt64BE(BigInt(counter));
	const hs = createHmac('sha1', key).update(counterBytes).digest();
	const offset = hs[hs.length - 1] & 0x0f;
	const binary = hs.readUInt32BE(offset) & 0x7fffffff;
	return (binary % 10 ** digits).toString().padStart(digits, '0');
}

/** Whether `code` is the HOTP code for `counter`, compared in constant time. */
export function verifyHOTP(
	key: Uint8Array,
	counter: number,
	digits: number,
	code: string
): boolean {
	const expected = Buffer.from(generateHOTP(key, counter, digits));
	const given = Buffer.from(code);
	// The length is public (always `digits`), so returning early here leaks nothing.
	return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The TOTP time step (RFC 6238 §4.2: T0 = 0) of a Unix time in milliseconds. */
export const totpCounter = (periodSeconds: number, now = Date.now()) =>
	Math.floor(now / 1000 / periodSeconds);

/** The TOTP code at `now`, as an authenticator app shows it. */
export function generateTOTP(
	key: Uint8Array,
	periodSeconds: number,
	digits: number,
	now = Date.now()
): string {
	return generateHOTP(key, totpCounter(periodSeconds, now), digits);
}

/**
 * The `otpauth://totp/` key URI (Google Authenticator's Key Uri Format) that a QR code
 * carries: `otpauth://totp/<issuer>:<account>?issuer=…&algorithm=SHA1&secret=…&period=…&digits=…`,
 * with the secret in upper-case base32 without padding. Byte-identical to @oslojs/otp's
 * `createTOTPKeyURI`.
 */
export function createTOTPKeyURI(
	issuer: string,
	accountName: string,
	key: Uint8Array,
	periodSeconds: number,
	digits: number
): string {
	const params = new URLSearchParams();
	params.set('issuer', issuer);
	params.set('algorithm', 'SHA1');
	params.set('secret', encodeBase32(key));
	params.set('period', periodSeconds.toString());
	params.set('digits', digits.toString());
	return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?${params}`;
}

// --- Base32 (RFC 4648 §6) ---

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Upper-case base32 without `=` padding, the form authenticator apps expect. */
export function encodeBase32(bytes: Uint8Array): string {
	let out = '';
	let buffer = 0;
	let bits = 0;
	for (const byte of bytes) {
		buffer = (buffer << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			bits -= 5;
			out += BASE32_ALPHABET[(buffer >>> bits) & 31];
		}
	}
	if (bits > 0) out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
	return out;
}

/**
 * Decodes base32 (either case, padding optional). Throws on any other character, and on
 * a length or trailing bits no encoder produces (a key copied with a character missing).
 */
export function decodeBase32(encoded: string): Uint8Array {
	const input = encoded.toUpperCase().replace(/=+$/, '');
	if ([1, 3, 6].includes(input.length % 8)) throw new SyntaxError('Invalid base32 length.');
	const out: number[] = [];
	let buffer = 0;
	let bits = 0;
	for (const char of input) {
		const value = BASE32_ALPHABET.indexOf(char);
		if (value === -1) throw new SyntaxError('Invalid base32 character.');
		buffer = ((buffer << 5) | value) & 0xffff;
		bits += 5;
		if (bits >= 8) {
			bits -= 8;
			out.push((buffer >>> bits) & 0xff);
		}
	}
	if (buffer & ((1 << bits) - 1)) throw new SyntaxError('Invalid base32 padding bits.');
	return new Uint8Array(out);
}
