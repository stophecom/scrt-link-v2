// Password-based encryption, encoding and signing helpers for secrets.
// Runs in the browser, the service worker and Node.js 18+ (uses Web Crypto API globals).
// decryptFile uses the File constructor, which requires Node.js 20+.
//
// Encrypted payload layout (encryptData / decryptData):
//   salt (16 bytes) || IV (16 bytes) || AES-256-GCM ciphertext + tag
// The key is PBKDF2-SHA256 (100,000 iterations) of the password and the salt.
// Existing secrets and file chunks depend on this layout: changing it breaks them.

// --- Internal helpers ---

/**
 * Generate cryptographically secure random bytes (salt, IV, etc.).
 */
const getRandomBytes = (length = 16) => crypto.getRandomValues(new Uint8Array(length));

/**
 * Encode a Blob as a `data:application/octet-stream;base64,...` URL.
 * decryptString reads it back with `fetch`.
 */
const blobToBase64 = async (blob: Blob): Promise<string> => {
	const buffer = await blob.arrayBuffer();
	const bytes = new Uint8Array(buffer);
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return `data:application/octet-stream;base64,${btoa(binary)}`;
};

// --- Text encoding ---

/**
 * Encode a string as UTF-8 bytes.
 */
export const encodeText = (text: string) => {
	const encoder = new TextEncoder();
	return encoder.encode(text);
};

/**
 * Decode UTF-8 bytes to a string.
 */
export const decodeText = (data: ArrayBuffer) => {
	const decoder = new TextDecoder();
	return decoder.decode(data);
};

// --- Random values and hashing ---

/**
 * Generate a random v4 UUID.
 */
export const generateUuid = () => crypto.randomUUID();

/**
 * Generate a random string from the 64-character base64url alphabet.
 * Used for the secret's master password (the part of the link after `#`).
 * 256 is a multiple of 64, so `byte % 64` picks every character with equal probability.
 */
export const generateRandomUrlSafeString = (length = 36) => {
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
	const numbers = '0123456789';
	// Restricted to the base64url alphabet (RFC 3986 unreserved): never percent-encoded,
	// never mangled by email/chat clients, and leaves `.` free as a fragment delimiter.
	const specialCharacters = '-_';
	const charset = [...letters, ...numbers, ...specialCharacters];

	const values = getRandomBytes(length);
	return Array.from(values, (v) => charset[v % charset.length]).join('');
};

/**
 * Hash a string with SHA-256.
 * Returns hex-encoded hash.
 */
export const sha256Hash = async (message: string) => {
	const buffer = await crypto.subtle.digest('SHA-256', encodeText(message));
	return Array.prototype.map
		.call(new Uint8Array(buffer), (x) => ('00' + x.toString(16)).slice(-2))
		.join('');
};

// --- Base64 encoding ---

/**
 * Encode binary data as standard base64 (RFC 4648 §4, with `=` padding).
 */
export const binaryToBase64 = (arrayBuffer: ArrayBuffer) => {
	// Convert in slices: spreading a whole large buffer into String.fromCharCode
	// exceeds the engine's argument limit (stack overflow above ~150 KB).
	const bytes = new Uint8Array(arrayBuffer);
	const SLICE = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += SLICE) {
		binary += String.fromCharCode(...bytes.subarray(i, i + SLICE));
	}
	return btoa(binary);
};

/**
 * Decode standard base64 to binary data.
 */
export const base64ToBinary = (base64: string) => {
	const base64Decoded = atob(base64);

	const stringToArrayBuffer = (str: string) => {
		const uint8Array = Uint8Array.from(str, (c) => c.charCodeAt(0));
		return uint8Array.buffer;
	};

	return stringToArrayBuffer(base64Decoded);
};

/**
 * Encode binary data as base64url (RFC 4648 §5): `-` `_` instead of `+` `/`, no `=` padding.
 * Safe to place in a URL fragment without percent-encoding or client mangling.
 */
export const binaryToBase64Url = (arrayBuffer: ArrayBuffer) =>
	binaryToBase64(arrayBuffer).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Decode base64url to binary data.
 * Tolerant: accepts both base64url (new links) and standard base64 (legacy links).
 * `atob` handles missing `=` padding, so only the alphabet needs mapping back.
 */
export const base64UrlToBinary = (base64Url: string) =>
	base64ToBinary(base64Url.replace(/-/g, '+').replace(/_/g, '/'));

// --- Password-based encryption (AES-256-GCM, PBKDF2) ---

/**
 * Encrypt data with AES-256-GCM using a random IV.
 * Returns a Blob of salt || IV || ciphertext. The salt is stored so decryptData
 * can derive the same key from the password.
 */
export const encryptData = async (
	data: ArrayBuffer,
	cryptoKey: CryptoKey,
	salt: Uint8Array<ArrayBuffer>
) => {
	const iv = getRandomBytes();
	const result = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, data);

	const encryptedBlob = new Blob([salt, iv, result]);
	return encryptedBlob;
};

/**
 * Decrypt a salt || IV || ciphertext Blob produced by encryptData.
 * Derives the key from the password and the embedded salt.
 * Throws if the password is wrong or the data was tampered with (GCM tag mismatch).
 */
export const decryptData = async (data: Blob, password: string) => {
	const [salt, iv, body] = await Promise.all([
		data.slice(0, 16).arrayBuffer(), // Salt
		data.slice(16, 32).arrayBuffer(), // IV
		data.slice(32).arrayBuffer() // Ciphertext, e.g. file content
	]);

	// Derive the same key from the password and salt
	const passwordKey = await crypto.subtle.importKey('raw', encodeText(password), 'PBKDF2', false, [
		'deriveKey'
	]);

	const derivedKey = await crypto.subtle.deriveKey(
		{
			name: 'PBKDF2',
			salt: salt,
			iterations: 100000, // Must match generateKeyFromPassword
			hash: 'SHA-256'
		},
		passwordKey,
		{
			name: 'AES-GCM',
			length: 256
		},
		false,
		['decrypt']
	);

	const decryptedData = await crypto.subtle.decrypt(
		{
			name: 'AES-GCM',
			iv: iv
		},
		derivedKey,
		body
	);
	return decryptedData;
};

/**
 * Derive an AES-256-GCM encryption key from a password with PBKDF2-SHA256.
 * Uses a fresh random salt on every call, so each payload gets its own key.
 * Returns the key and the salt (which encryptData stores with the ciphertext).
 */
export const generateKeyFromPassword = async (password: string) => {
	const salt = getRandomBytes();
	const passwordKey = await crypto.subtle.importKey('raw', encodeText(password), 'PBKDF2', false, [
		'deriveKey'
	]);

	const cryptoKey = await crypto.subtle.deriveKey(
		{
			name: 'PBKDF2',
			salt: salt,
			iterations: 100000, // Must match decryptData
			hash: 'SHA-256'
		},
		passwordKey,
		{
			name: 'AES-GCM',
			length: 256
		},
		false,
		['encrypt']
	);

	return {
		cryptoKey,
		salt
	};
};

/**
 * Encrypt a string with a password.
 * Returns a base64 data URL of salt || IV || ciphertext.
 */
export const encryptString = async (text: string, password: string) => {
	const data = encodeText(text).buffer as ArrayBuffer;

	const { cryptoKey, salt } = await generateKeyFromPassword(password);
	const encryptedData = await encryptData(data, cryptoKey, salt);

	const encryptedDataBase64 = await blobToBase64(encryptedData);
	return encryptedDataBase64;
};

/**
 * Encrypt a file (or file chunk) with a password.
 * Returns a Blob of salt || IV || ciphertext.
 */
export const encryptFile = async (file: File | Blob, password: string) => {
	const data = await file.arrayBuffer();

	const { cryptoKey, salt } = await generateKeyFromPassword(password);

	return encryptData(data, cryptoKey, salt);
};

/**
 * Decrypt a base64 data URL produced by encryptString.
 */
export const decryptString = async (base64DataUrl: string, password: string) => {
	const base64Response = await fetch(base64DataUrl);
	const blob = await base64Response.blob();

	const decryptedData = await decryptData(blob, password);
	const result = decodeText(decryptedData);

	return result;
};

/**
 * Decrypt a whole file in memory and return it as a File.
 * Not in use: files are decrypted chunk by chunk in the service worker
 * (see handleFileChunksDownload). Could be used for small files.
 */
export const decryptFile = async (file: Blob, password: string, fileName: string) => {
	const decryptedData = await decryptData(file, password);

	return new File([decryptedData], fileName);
};

// --- Digital signatures (ECDSA P-384) ---
// The secret creator signs each file chunk's random name with the private key.
// The server stores the public key and only presigns a chunk download for a
// valid signature (see getSignedChunkUrl).

/**
 * Generate an ECDSA P-384 key pair for signing file chunk names.
 */
export const generateKeyPair = async () =>
	await crypto.subtle.generateKey(
		{
			name: 'ECDSA',
			namedCurve: 'P-384'
		},
		true,
		['sign', 'verify']
	);

export const pemHeader = '-----BEGIN PUBLIC KEY-----';
export const pemFooter = '-----END PUBLIC KEY-----';

/**
 * Export a public key as a PEM string (SPKI, base64 between header and footer).
 */
export const exportPublicKey = async (key: CryptoKey) => {
	const exported = await crypto.subtle.exportKey('spki', key);
	const exportedAsBase64 = binaryToBase64(exported);
	const pemExported = `${pemHeader}\n${exportedAsBase64}\n${pemFooter}`;

	return pemExported;
};

/**
 * Import an ECDSA P-384 public key from a PEM string produced by exportPublicKey.
 */
export const importPublicKey = (pem: string) => {
	// Take the part of the PEM string between header and footer
	const pemContents = pem.substring(pemHeader.length, pem.length - pemFooter.length);

	const binaryKey = base64ToBinary(pemContents);

	return crypto.subtle.importKey(
		'spki',
		binaryKey,
		{
			name: 'ECDSA',
			namedCurve: 'P-384'
		},
		true,
		['verify']
	);
};

/**
 * Sign a message with an ECDSA private key (SHA-384).
 * Returns base64-encoded signature.
 */
export const signMessage = async (message: string, privateKey: CryptoKey) => {
	const encoded = encodeText(message);
	const signature = await crypto.subtle.sign(
		{
			name: 'ECDSA',
			hash: { name: 'SHA-384' }
		},
		privateKey,
		encoded
	);
	const signatureAsBase64 = binaryToBase64(signature);
	return signatureAsBase64;
};

/**
 * Verify a base64-encoded ECDSA signature (SHA-384) over a message.
 * Returns true if the signature is valid for the public key.
 */
export const verifyMessageSignature = async (
	message: string,
	signature: string,
	publicKey: CryptoKey
) => {
	const encoded = encodeText(message);
	const signatureDecoded = base64ToBinary(signature);

	const result = await crypto.subtle.verify(
		{
			name: 'ECDSA',
			hash: { name: 'SHA-384' }
		},
		publicKey,
		signatureDecoded,
		encoded
	);

	return result;
};
