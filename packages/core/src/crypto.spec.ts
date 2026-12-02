import { describe, expect, test } from 'vitest';

import { base64ToBinary, binaryToBase64 } from './crypto';
import { decryptResponseContent, encryptResponseContent, generateAESKey } from './rsa';

const randomBytes = (length: number) => {
	const bytes = new Uint8Array(length);
	// getRandomValues fills at most 64 KiB per call.
	for (let offset = 0; offset < length; offset += 65536) {
		crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65536, length)));
	}
	return bytes;
};

describe('binaryToBase64', () => {
	test('matches the platform encoder for every padding case', () => {
		for (let length = 0; length <= 6; length++) {
			const bytes = randomBytes(length);
			expect(binaryToBase64(bytes.buffer)).toBe(Buffer.from(bytes).toString('base64'));
		}
	});

	test('encodes inputs far beyond the argument-spread limit (1 MiB)', () => {
		// Spreading a large Uint8Array into String.fromCharCode overflows the call
		// stack somewhere above ~150 KB, which broke large request responses.
		const bytes = randomBytes(1024 * 1024);

		const encoded = binaryToBase64(bytes.buffer);

		expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
		expect(new Uint8Array(base64ToBinary(encoded))).toEqual(bytes);
	});
});

describe('response content encryption', () => {
	test('round-trips a 750 KB text response', async () => {
		const key = await generateAESKey();
		const text = 'ünïcødé 🔐 '.repeat(64 * 1024); // ~750 KB UTF-8

		const encrypted = await encryptResponseContent(text, key);

		expect(await decryptResponseContent(encrypted, key)).toBe(text);
	});
});
