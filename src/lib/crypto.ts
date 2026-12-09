// Server-side hashing, random token and encoding helpers.
// Runs only on the server (Node.js 20+, uses the `crypto` module).
// Browser and shared crypto lives in @scrt-link/core (packages/core/src/crypto.ts).

import crypto from 'crypto';

// --- Password hashing (scrypt) ---

/**
 * Hash a password (or auth verifier) with scrypt and a random 16-byte salt.
 * Returns `saltHex:keyLength:derivedKeyHex`. The key length is stored so
 * verifyPassword derives a key of the same size.
 */
export async function scryptHash(str: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const salt = crypto.randomBytes(16);
		const keyLength = 64; // Derived key length in bytes
		crypto.scrypt(str, salt, keyLength, (err, derivedKey) => {
			if (err) {
				return reject(err);
			}
			const hash = `${salt.toString('hex')}:${keyLength}:${derivedKey.toString('hex')}`;
			resolve(hash);
		});
	});
}

/**
 * Verify a password against a `saltHex:keyLength:derivedKeyHex` hash from scryptHash.
 * Compares in constant time.
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
	return new Promise((resolve, reject) => {
		const [saltHex, keyLength, keyHex] = hash.split(':');
		const salt = Buffer.from(saltHex, 'hex');
		const originalKey = Buffer.from(keyHex, 'hex');

		crypto.scrypt(password, salt, parseInt(keyLength, 10), (err, derivedKey) => {
			if (err) {
				return reject(err);
			}
			resolve(crypto.timingSafeEqual(originalKey, derivedKey)); // Prevent timing attacks
		});
	});
}

// --- Random codes and tokens ---

/**
 * Generate a numeric one-time code (default 6 digits), zero-padded.
 * Used for email verification.
 */
export const generateOtp = (size: number = 6) => {
	const randomBytes = crypto.randomBytes(4); // 4 bytes = 32 bits
	const randomInt = parseInt(randomBytes.toString('hex'), 16);
	// Limit to a `size`-digit number using modulus
	const code = randomInt % Math.pow(10, size);
	// Zero-pad so it is always `size` digits
	return code.toString().padStart(size, '0');
};

/**
 * Generate a random string of letters and digits.
 * 62 does not divide 256, so `byte % 62` is slightly biased: use it for
 * identifiers (e.g. receipt ids), not for secrets.
 */
export const generateRandomAlphanumericString = (length = 36) => {
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
	const numbers = '0123456789';
	const charset = [...letters, ...numbers];

	const values = crypto.randomBytes(length);
	return Array.from(values, (v) => charset[v % charset.length]).join('');
};

/**
 * Generate a random URL-safe base64 token (default 32 bytes).
 * Used for session tokens, API keys and invite tokens.
 */
export const generateBase64Token = (byteLength = 32) => {
	const array = new Uint8Array(byteLength);
	crypto.getRandomValues(array);
	return base64UrlSafeEncode(base64Encode(arrayBufferToString(array.buffer)));
};

// --- Base64 encoding ---

/**
 * Encode a string to standard base64.
 * Note: the string is read as UTF-8, so byte values above 0x7F become two bytes.
 */
export function base64Encode(str: string) {
	return Buffer.from(str, 'utf-8').toString('base64');
}

/**
 * Decode standard base64 to a UTF-8 string.
 */
export function base64Decode(base64str: string) {
	return Buffer.from(base64str, 'base64').toString();
}

/**
 * Convert standard base64 to base64url: `-` `_` instead of `+` `/`, no `=` padding.
 */
export function base64UrlSafeEncode(base64string: string) {
	return base64string.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Convert base64url back to standard base64, restoring `=` padding.
 * Returns base64, not decoded data.
 */
export function base64UrlSafeDecode(urlSafeBase64: string) {
	let base64 = urlSafeBase64.replace(/-/g, '+').replace(/_/g, '/');
	const padding = base64.length % 4;
	if (padding === 2) {
		base64 += '==';
	} else if (padding === 3) {
		base64 += '=';
	}
	return base64;
}

/**
 * Map each byte to the character with the same code (a "binary string").
 */
export const arrayBufferToString = (buffer: ArrayBuffer) =>
	String.fromCharCode(...new Uint8Array(buffer));

/**
 * Map each character code of a binary string back to a byte.
 */
export const stringToArrayBuffer = (str: string) => {
	const uint8Array = Uint8Array.from(str, (c) => c.charCodeAt(0));
	return uint8Array.buffer;
};
