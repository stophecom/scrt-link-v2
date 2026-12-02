import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { importPublicKey, sha256Hash, verifyMessageSignature } from '@scrt-link/core';
import { error } from '@sveltejs/kit';

import { PUBLIC_S3_BUCKET } from '$env/static/public';
import { s3Client } from '$lib/s3';

/**
 * Presigns a short-lived GET for one encrypted file chunk.
 *
 * The uploader names each chunk with a random `key`, signs it, and stores the
 * object at `sha256(key)` in our bucket. The caller proves ownership by
 * presenting a signature over `key`, so the object to sign is derived from that
 * key here, server-side. Client-supplied `bucket`/`keyHash` are deliberately
 * ignored: trusting them let any key holder presign any object the S3
 * credentials can read.
 */
export const getSignedChunkUrl = async ({
	key,
	signature,
	publicKeyPem
}: {
	key: string;
	signature: unknown;
	publicKeyPem: string;
}) => {
	if (!key || typeof signature !== 'string') {
		error(400, 'File key or signature missing.');
	}

	const publicKey = await importPublicKey(publicKeyPem).catch(() => null);
	if (!publicKey) {
		error(400, 'Public key missing or invalid.');
	}

	const isSignatureValid = await verifyMessageSignature(key, signature, publicKey).catch(
		() => false
	);
	if (!isSignatureValid) {
		error(400, 'Invalid signature');
	}

	const url = await getSignedUrl(
		s3Client,
		new GetObjectCommand({ Bucket: PUBLIC_S3_BUCKET, Key: await sha256Hash(key) }),
		{ expiresIn: 5 * 60 }
	);

	if (!url) {
		error(400, `Couldn't get signed url. File no longer exist.`);
	}

	return url;
};
