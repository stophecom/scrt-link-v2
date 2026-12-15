// Client-side encryption for the MCP server (Node 22+, WebCrypto). Same formats as the
// web app and @scrt-link/client: secrets are AES-GCM encrypted with the key that goes in
// the link's fragment; requests use an RSA-OAEP key pair whose private key stays in this
// process. Nothing here touches the network.

import {
	decryptResponseContent,
	encryptRequestNote,
	encryptString,
	exportPublicKey,
	exportPublicKeyJWK,
	generateKeyPair,
	generateRandomUrlSafeString,
	generateRSAKeyPair,
	MASTER_PASSWORD_LENGTH,
	SECRET_ID_LENGTH,
	SecretType,
	sha256Hash,
	unwrapAESKeyWithRSA
} from '@scrt-link/core';

// --- Secrets ---

export type SealedSecret = {
	/** The body for POST /api/v1/secrets. Holds only ciphertext and a hash of the link id. */
	body: {
		secretIdHash: string;
		meta: string;
		content: string;
		publicKey: string;
		publicNote?: string;
		expiresIn: number;
		viewLimit: 1;
	};
	/** The secret link. Whoever has it can read the secret once: never hand it to the model. */
	link: string;
	/** The key in the link's fragment, for the leak guard. */
	masterKey: string;
};

/**
 * Encrypts a text secret for a one-time link on `host`. Returns the API body and the
 * link (`https://<host>/s#<masterKey>`). Compatible with existing links: the server
 * stores sha256(masterKey[SECRET_ID_LENGTH:]) and the AES-GCM ciphertext of meta and content.
 */
export const sealSecret = async (
	content: string,
	{ host, expiresIn, publicNote }: { host: string; expiresIn: number; publicNote?: string }
): Promise<SealedSecret> => {
	const masterKey = generateRandomUrlSafeString(MASTER_PASSWORD_LENGTH);
	const keyPair = await generateKeyPair();

	return {
		body: {
			secretIdHash: await sha256Hash(masterKey.substring(SECRET_ID_LENGTH)),
			meta: await encryptString(JSON.stringify({ secretType: SecretType.TEXT }), masterKey),
			content: await encryptString(content, masterKey),
			publicKey: await exportPublicKey(keyPair.publicKey),
			...(publicNote ? { publicNote } : {}),
			expiresIn,
			viewLimit: 1
		},
		link: `${linkOrigin(host)}/s#${masterKey}`,
		masterKey
	};
};

// --- Requests ---

export type PreparedRequest = {
	/** The body for POST /api/v1/secret-requests. */
	body: { requestIdHash: string; publicKey: string; encryptedNote?: string; expiresIn: number };
	/** Kept in memory only; decrypts the answer. */
	privateKey: CryptoKey;
	/**
	 * The link the human opens to answer. Not confidential: it carries the request id and
	 * the key for the note the agent wrote, and can only *encrypt* an answer for us.
	 */
	requestLink: string;
};

/** Generates the key pair and link for a text-only secret request. */
export const prepareRequest = async ({
	host,
	note,
	expiresIn
}: {
	host: string;
	note?: string;
	expiresIn: number;
}): Promise<PreparedRequest> => {
	const keyPair = await generateRSAKeyPair();
	const requestId = generateRandomUrlSafeString(36);
	const requestIdHash = await sha256Hash(requestId);

	let encryptedNote: string | undefined;
	let fragment = requestId;
	if (note?.trim()) {
		const sealed = await encryptRequestNote(note.trim());
		encryptedNote = sealed.encryptedNote;
		// `.` separates the request id from the note key, as in the web app.
		fragment = `${requestId}.${sealed.noteKey}`;
	}

	return {
		body: {
			requestIdHash,
			publicKey: await exportPublicKeyJWK(keyPair.publicKey),
			...(encryptedNote ? { encryptedNote } : {}),
			expiresIn
		},
		privateKey: keyPair.privateKey,
		requestLink: `${linkOrigin(host)}/r/${requestIdHash}#${fragment}`
	};
};

export type EncryptedResponse = {
	wrappedResponseKey: string;
	encryptedResponseContent: string;
};

/** Decrypts a request's text answer: RSA-OAEP unwraps the AES key, AES-GCM the content. */
export const openResponse = async (privateKey: CryptoKey, response: EncryptedResponse) => {
	const aesKey = await unwrapAESKeyWithRSA(response.wrappedResponseKey, privateKey);
	return decryptResponseContent(response.encryptedResponseContent, aesKey);
};

// --- Hosts ---

/** https for real hosts; http only for local development. */
export const linkOrigin = (host: string) =>
	/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? `http://${host}` : `https://${host}`;

// --- Generated secrets ---

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.!@#%^*+=';

/**
 * A random password from a 68-character alphabet without look-alikes (0/O, 1/l/I) or
 * shell- and quote-sensitive characters. Rejection sampling keeps every character
 * equally likely.
 */
export const generatePassword = (length: number) => {
	const limit = 256 - (256 % PASSWORD_ALPHABET.length);
	let out = '';
	while (out.length < length) {
		for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
			if (byte < limit) out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
			if (out.length === length) break;
		}
	}
	return out;
};
