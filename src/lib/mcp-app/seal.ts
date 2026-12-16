// Encrypts a text secret for the MCP App's create-secret view. Runs in the view's sandboxed
// iframe inside the chat client (and in Node for tests); WebCrypto only, no network.
// Same format as the website's secret form and the @scrt-link/mcp server, so the links open
// on the normal reveal page.

import {
	encryptString,
	exportPublicKey,
	generateKeyPair,
	generateRandomUrlSafeString,
	MASTER_PASSWORD_LENGTH,
	SECRET_ID_LENGTH,
	SecretType,
	sha256Hash
} from '@scrt-link/core';

export type SealedTextSecret = {
	/** Arguments for the app-only `store_secret` tool: ciphertext and a hash of the link id. */
	body: {
		secretIdHash: string;
		meta: string;
		content: string;
		publicKey: string;
	};
	/** The one-time link. It holds the key: show it to the user only, never to the model. */
	link: string;
};

/**
 * Encrypts `content` (plain text) and returns the store body plus the link
 * `<origin>/s#<masterKey>`. The server gets sha256(masterKey[SECRET_ID_LENGTH:]) and the
 * AES-GCM ciphertext of meta and content (see encryptString: a data URL of base64
 * salt || IV || ciphertext || tag, key derived from the link key with PBKDF2).
 * With a password, meta and content are encrypted with it first, then with the link key
 * (the same layering as the website and @scrt-link/client).
 */
export const sealTextSecret = async (
	content: string,
	{ origin, password }: { origin: string; password?: string }
): Promise<SealedTextSecret> => {
	const masterKey = generateRandomUrlSafeString(MASTER_PASSWORD_LENGTH);
	const keyPair = await generateKeyPair();

	let meta = JSON.stringify({ secretType: SecretType.TEXT });
	let body = content;
	if (password) {
		meta = await encryptString(meta, password);
		body = await encryptString(body, password);
	}

	return {
		body: {
			secretIdHash: await sha256Hash(masterKey.substring(SECRET_ID_LENGTH)),
			meta: await encryptString(meta, masterKey),
			content: await encryptString(body, masterKey),
			publicKey: await exportPublicKey(keyPair.publicKey)
		},
		link: `${origin}/s#${masterKey}`
	};
};
