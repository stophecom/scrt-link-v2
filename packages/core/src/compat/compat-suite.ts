// Backward-compatibility tests for every stored or shared crypto format.
// Shared by compat.spec.ts (Node: server, API) and compat.browser.spec.ts (Chromium:
// where secrets are actually decrypted).
//
// fixtures-v*.json hold ciphertexts, wrapped keys, hashes and signatures produced by
// a past release. Existing secrets, links, accounts and recovery codes depend on these
// formats, so the code on every branch must still read them.
//
// Never edit or regenerate a fixture file: a failing test here means the change would
// lock users out of their data. When a format changes on purpose, keep reading the old
// one, and add a new fixtures-v<N>.json produced by the new code next to the old ones.

import { describe, expect, test } from 'vitest';

import {
	base64ToBinary,
	binaryToBase64,
	decodeRecoveryCode,
	decodeText,
	decryptData,
	decryptRequestNote,
	decryptResponseContent,
	decryptString,
	decryptWithKey,
	deriveAuthVerifier,
	derivePDK,
	encodeRecoveryCode,
	hashRecoveryKey,
	importPublicKey,
	importPublicKeyJWK,
	sha256Hash,
	unwrapAESKeyWithRSA,
	unwrapMasterKey,
	unwrapMasterKeyWithRecovery,
	unwrapPrivateKey,
	verifyMessageSignature
} from '../index';
import v1 from './fixtures-v1.json';

// PBKDF2 at 600k iterations takes about a second per derivation.
const SLOW = 30_000;

const fixtureSets = [v1];

/**
 * Register the compatibility tests for every fixture set.
 */
export function defineCompatTests() {
	for (const f of fixtureSets) {
		describe(`crypto compatibility: fixtures v${f.version} (${f.createdAt})`, () => {
			// --- Secrets ---

			test('decrypts a text secret with the link master password', async () => {
				const { masterPassword, encrypted, plaintext } = f.secrets.text;
				expect(await decryptString(encrypted, masterPassword)).toBe(plaintext);
			});

			test('decrypts secret meta', async () => {
				const { masterPassword, encrypted, plaintext } = f.secrets.meta;
				expect(await decryptString(encrypted, masterPassword)).toBe(plaintext);
			});

			test('decrypts a password-protected secret (password inside master password)', async () => {
				const { masterPassword, password, encrypted, plaintext } = f.secrets.layered;
				const inner = await decryptString(encrypted, masterPassword);
				expect(await decryptString(inner, password)).toBe(plaintext);
			});

			test('decrypts a file chunk', async () => {
				const { password, encryptedBase64, plaintextBase64 } = f.secrets.fileChunk;
				const decrypted = await decryptData(new Blob([base64ToBinary(encryptedBase64)]), password);
				expect(binaryToBase64(decrypted)).toBe(plaintextBase64);
			});

			test('rejects a secret with the wrong password', async () => {
				await expect(decryptString(f.secrets.text.encrypted, 'wrong')).rejects.toThrow();
			});

			// --- File chunk signatures ---

			test('verifies a stored chunk signature against a stored PEM public key', async () => {
				const { publicKeyPem, message, signature } = f.signature;
				const publicKey = await importPublicKey(publicKeyPem);
				expect(await verifyMessageSignature(message, signature, publicKey)).toBe(true);
				expect(await verifyMessageSignature(`${message}x`, signature, publicKey)).toBe(false);
			});

			// --- Hashes ---

			test('sha256Hash output is unchanged (secret IDs, session tokens, chunk keys)', async () => {
				for (const { input, hex } of f.sha256) {
					expect(await sha256Hash(input)).toBe(hex);
				}
			});

			// --- Account key hierarchy ---

			test(
				'derives the same auth verifier (login depends on it)',
				async () => {
					const { password, email, authVerifier } = f.keyHierarchy;
					expect(await deriveAuthVerifier(password, email)).toBe(authVerifier);
				},
				SLOW
			);

			test(
				'unwraps a stored master key with the password-derived key',
				async () => {
					const k = f.keyHierarchy;
					const pdk = await derivePDK(k.password, k.pdkSalt, k.pdkIterations);
					const masterKey = await unwrapMasterKey(k.encryptedMasterKey, pdk);
					const raw = await crypto.subtle.exportKey('raw', masterKey);
					expect(binaryToBase64(raw)).toBe(k.masterKeyRawBase64);
				},
				SLOW
			);

			test('recovery code round-trips to the stored hash and unwraps the master key', async () => {
				const k = f.keyHierarchy;
				const bytes = decodeRecoveryCode(k.recoveryCode);
				expect(encodeRecoveryCode(bytes)).toBe(k.recoveryCode);
				expect(await hashRecoveryKey(bytes)).toBe(k.recoveryKeyHash);

				// Hand-typed codes: lower case, no dashes, spaces.
				const typed = k.recoveryCode.toLowerCase().replace(/-/g, ' ');
				expect(decodeRecoveryCode(typed)).toEqual(bytes);

				const masterKey = await unwrapMasterKeyWithRecovery(k.recoveryEncryptedMasterKey, bytes);
				const raw = await crypto.subtle.exportKey('raw', masterKey);
				expect(binaryToBase64(raw)).toBe(k.masterKeyRawBase64);
			});

			test('decrypts data encrypted with the master key', async () => {
				const k = f.keyHierarchy;
				const masterKey = await importMasterKey(k.masterKeyRawBase64);
				const decrypted = await decryptWithKey(
					base64ToBinary(k.encryptedWithMasterKey.encryptedBase64),
					masterKey
				);
				expect(decodeText(decrypted)).toBe(k.encryptedWithMasterKey.plaintext);
			});

			// --- Secret Requests ---

			test('decrypts a request response with the wrapped RSA private key', async () => {
				const r = f.secretRequest;
				const masterKey = await importMasterKey(f.keyHierarchy.masterKeyRawBase64);
				const privateKey = await unwrapPrivateKey(r.wrappedPrivateKey, masterKey);
				const aesKey = await unwrapAESKeyWithRSA(r.wrappedAesKey, privateKey);
				expect(await decryptResponseContent(r.response.encrypted, aesKey)).toBe(
					r.response.plaintext
				);
			});

			test('imports a stored RSA public key', async () => {
				const key = await importPublicKeyJWK(f.secretRequest.publicKeyJwk);
				expect(key.algorithm.name).toBe('RSA-OAEP');
			});

			test('decrypts a request note with base64url and legacy base64 keys', async () => {
				const { encryptedNote, noteKey, legacyNoteKey, plaintext } = f.secretRequest.note;
				expect(await decryptRequestNote(encryptedNote, noteKey)).toBe(plaintext);
				expect(await decryptRequestNote(encryptedNote, legacyNoteKey)).toBe(plaintext);
			});
		});
	}
}

// --- Helpers ---

/**
 * Import a raw base64 master key with the usages unwrapMasterKey gives it.
 */
function importMasterKey(rawBase64: string) {
	return crypto.subtle.importKey('raw', base64ToBinary(rawBase64), { name: 'AES-GCM' }, false, [
		'encrypt',
		'decrypt',
		'wrapKey',
		'unwrapKey'
	]);
}
