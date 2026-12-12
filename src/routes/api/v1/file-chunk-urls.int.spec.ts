import { randomUUID } from 'node:crypto';

import { exportPublicKey, generateKeyPair, sha256Hash, signMessage } from '@scrt-link/core';
import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { secretRequest } from '#lib/server/db/schema.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import { createSecret, createUser } from '#test/integration/factories.ts';

// Capture what would be presigned instead of talking to S3.
const signed = vi.hoisted(() => ({ inputs: [] as { Bucket?: string; Key?: string }[] }));
vi.mock('@aws-sdk/s3-request-presigner', () => ({
	getSignedUrl: vi.fn(async (_client, command: { input: { Bucket?: string; Key?: string } }) => {
		signed.inputs.push(command.input);
		return 'https://s3.example.test/signed';
	})
}));

const { POST: secretChunkUrl } = await import('./secrets/files/[key]/+server');
const { POST: requestChunkUrl } = await import('./secret-requests/files/[key]/+server');

const TEST_BUCKET = 'test-bucket'; // PUBLIC_S3_BUCKET in .env.test

const signedChunk = async () => {
	const { privateKey, publicKey } = await generateKeyPair();
	const key = randomUUID();
	return {
		key,
		publicKeyPem: await exportPublicKey(publicKey),
		signature: await signMessage(key, privateKey)
	};
};

type Handler = typeof secretChunkUrl | typeof requestChunkUrl;

const call = (handler: Handler, key: string, body: Record<string, unknown>) =>
	// Both routes take the same event shape; only their route ids differ.
	orHttpError(invoke(handler as typeof secretChunkUrl, { params: { key }, json: body }));

beforeEach(() => {
	signed.inputs.length = 0;
});

describe.each([
	{
		name: 'POST /api/v1/secrets/files/[key]',
		handler: (): Handler => secretChunkUrl,
		setup: async (publicKeyPem: string) => {
			const row = await createSecret({ publicKey: publicKeyPem });
			return { secretIdHash: row.secretIdHash };
		}
	},
	{
		name: 'POST /api/v1/secret-requests/files/[key]',
		handler: (): Handler => requestChunkUrl,
		setup: async (publicKeyPem: string) => {
			const owner = await createUser();
			const requestIdHash = `req-${randomUUID()}`;
			await db.insert(secretRequest).values({
				requestIdHash,
				publicKey: 'rsa-jwk',
				encryptedPrivateKey: 'wrapped',
				responseFilePublicKey: publicKeyPem,
				expiresAt: new Date(Date.now() + 3600_000),
				userId: owner.id
			});
			return { requestIdHash };
		}
	}
])('$name', ({ handler, setup }) => {
	test('presigns the object derived from the signed key, in the app bucket', async () => {
		const chunk = await signedChunk();
		const ids = await setup(chunk.publicKeyPem);

		const response = await call(handler(), chunk.key, {
			...ids,
			bucket: TEST_BUCKET,
			keyHash: await sha256Hash(chunk.key),
			signature: chunk.signature
		});

		expect(response).toBeInstanceOf(Response);
		expect(await (response as Response).json()).toEqual({ url: 'https://s3.example.test/signed' });
		expect(signed.inputs).toEqual([
			expect.objectContaining({ Bucket: TEST_BUCKET, Key: await sha256Hash(chunk.key) })
		]);
	});

	test('a valid signature cannot be redirected to another object or bucket', async () => {
		// The caller legitimately owns the signing key, signs any string, and asks
		// for an unrelated object in an unrelated bucket.
		const chunk = await signedChunk();
		const ids = await setup(chunk.publicKeyPem);

		const response = await call(handler(), chunk.key, {
			...ids,
			bucket: 'someone-elses-bucket',
			keyHash: 'private/backup.sql',
			signature: chunk.signature
		});

		const presigned = signed.inputs.map(({ Bucket, Key }) => ({ Bucket, Key }));
		expect(presigned).not.toContainEqual({
			Bucket: 'someone-elses-bucket',
			Key: 'private/backup.sql'
		});
		// Either refused outright, or confined to the signed key in our bucket.
		if (response instanceof Response) {
			expect(presigned).toEqual([{ Bucket: TEST_BUCKET, Key: await sha256Hash(chunk.key) }]);
		} else {
			expect(response.status).toBe(400);
		}
	});

	test('rejects a signature over a different key', async () => {
		const chunk = await signedChunk();
		const ids = await setup(chunk.publicKeyPem);

		const response = await call(handler(), randomUUID(), {
			...ids,
			signature: chunk.signature
		});

		expect(isHttpError(response) && response.status).toBe(400);
		expect(signed.inputs).toHaveLength(0);
	});
});
