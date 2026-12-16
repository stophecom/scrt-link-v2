import { exportPublicKey, generateKeyPair, sha256Hash } from '@scrt-link/core';
import { describe, expect, test, vi } from 'vitest';

import { SecretType, TierOptions } from '#lib/data/enums.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, secret } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser, createWhiteLabelSite } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { POST } = await import('./+server');

const apiUser = async (tier = TierOptions.TOP_SECRET_SERVICE) => {
	const owner = await createUser({ subscriptionTier: tier });
	const token = `test-${crypto.randomUUID()}`;
	await db.insert(apiKey).values({ key: token, userId: owner.id });
	return { owner, token };
};

const secretBody = async (overrides: Record<string, unknown> = {}) => {
	const { publicKey } = await generateKeyPair();
	return {
		secretIdHash: await sha256Hash(crypto.randomUUID()),
		publicKey: await exportPublicKey(publicKey),
		meta: 'encrypted-meta',
		content: 'encrypted-content',
		expiresIn: defaultExpiresIn,
		viewLimit: 1,
		...overrides
	};
};

const create = async (token: string, body: Record<string, unknown>, host?: string) =>
	invoke(POST, {
		json: body,
		headers: {
			authorization: `Bearer ${token}`,
			'x-checksum': await sha256Hash(JSON.stringify(body)),
			...(host ? { 'x-host': host } : {})
		}
	});

const secretCount = async () => (await db.select().from(secret)).length;

describe('POST /api/v1/secrets: white-label secret types', () => {
	test("rejects a secret type the white-label site hasn't enabled", async () => {
		const { owner, token } = await apiUser();
		const site = await createWhiteLabelSite({
			userId: owner.id,
			enabledSecretTypes: [SecretType.TEXT]
		});

		const response = await create(
			token,
			await secretBody({ secretType: SecretType.REDIRECT }),
			site.customDomain!
		);

		expect(response.status).toBe(403);
		expect(await secretCount()).toBe(0);
	});

	test('accepts a type the site has enabled', async () => {
		const { owner, token } = await apiUser();
		const site = await createWhiteLabelSite({
			userId: owner.id,
			enabledSecretTypes: [SecretType.TEXT]
		});

		const response = await create(token, await secretBody(), site.customDomain!);

		expect(response.status).toBe(200);
		expect(await secretCount()).toBe(1);
	});

	test('accepts any plan-included type on the main app', async () => {
		const { token } = await apiUser();

		const response = await create(token, await secretBody({ secretType: SecretType.REDIRECT }));

		expect(response.status).toBe(200);
	});
});

describe('POST /api/v1/secrets: malformed body', () => {
	test('answers invalid JSON with 400 and CORS headers', async () => {
		const { token } = await apiUser();
		const rawJson = '{"secretIdHash": ';

		const response = await invoke(POST, {
			rawJson,
			headers: { authorization: `Bearer ${token}`, 'x-checksum': await sha256Hash(rawJson) }
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: 'Invalid JSON.' });
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
	});
});
