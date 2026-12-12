/**
 * Contract test: the published API client (`@scrt-link/client`, also served as
 * the hosted client module) against the real `POST /api/v1/secrets` handler.
 * Catches drift between what the client sends and what the API validates.
 */
import { decryptString, SECRET_ID_LENGTH, sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { verifyPassword } from '#lib/crypto.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, secret } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser, createWhiteLabelSite } from '#test/integration/factories.ts';

import { scrtLink, SecretType } from '../../../../../packages/client/src/index';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { POST } = await import('./+server');

const realFetch = globalThis.fetch;

/** Routes the client's request to the handler, as the deployed app would. */
beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			if (String(url).startsWith('data:')) return realFetch(url);
			return invoke(POST, {
				url: String(url),
				json: JSON.parse(init.body as string),
				headers: Object.fromEntries(new Headers(init.headers))
			});
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const apiUser = async (tier = TierOptions.TOP_SECRET_SERVICE) => {
	const owner = await createUser({ subscriptionTier: tier });
	const token = `test-${crypto.randomUUID()}`;
	await db.insert(apiKey).values({ key: token, userId: owner.id });
	return { owner, token };
};

const storedSecret = async (secretLink: string) => {
	const masterKey = secretLink.split('#')[1];
	const secretIdHash = await sha256Hash(masterKey.substring(SECRET_ID_LENGTH));
	const [row] = await db.select().from(secret).where(eq(secret.secretIdHash, secretIdHash));
	return { row, masterKey };
};

describe('@scrt-link/client against POST /api/v1/secrets', () => {
	test('creates a secret the recipient can find and decrypt from the link', async () => {
		const { owner, token } = await apiUser();

		const result = await scrtLink(token).createSecret('hello from the client', {
			publicNote: 'For Bob',
			viewLimit: 3
		});

		expect(result.error).toBeUndefined();
		expect(result.secretLink).toMatch(/^https:\/\/scrt\.link\/s#/);
		expect(result.viewLimit).toBe(3);

		const { row, masterKey } = await storedSecret(result.secretLink);
		expect(row).toMatchObject({
			receiptId: result.receiptId,
			userId: owner.id,
			publicNote: 'For Bob',
			viewLimit: 3,
			passwordHash: null
		});
		expect(await decryptString(row.content!, masterKey)).toBe('hello from the client');
		expect(JSON.parse(await decryptString(row.meta!, masterKey))).toEqual({
			secretType: SecretType.TEXT
		});
	});

	test('stores a password hash, never the password', async () => {
		const { token } = await apiUser();

		const result = await scrtLink(token).createSecret('hello', { password: 'hunter2' });

		const { row } = await storedSecret(result.secretLink);
		expect(row.passwordHash).not.toBe('hunter2');
		expect(await verifyPassword('hunter2', row.passwordHash!)).toBe(true);
	});

	test('creates a secret on the API key owner’s white-label domain', async () => {
		const { owner, token } = await apiUser();
		const site = await createWhiteLabelSite({ userId: owner.id });

		const result = await scrtLink(token).createSecret('hello', { host: site.customDomain! });

		expect(result.secretLink.startsWith(`https://${site.customDomain}/s#`)).toBe(true);
		const { row } = await storedSecret(result.secretLink);
		expect(row.whiteLabelSiteId).toBe(site.id);
	});

	test('returns the API error, and no link, for an unknown API key', async () => {
		const result = await scrtLink('not-a-key').createSecret('hello');

		expect(result).toEqual({ error: 'Invalid API key.' });
		expect(await db.select().from(secret)).toHaveLength(0);
	});

	test('returns the API error for a plan without API access', async () => {
		const { token } = await apiUser(TierOptions.CONFIDENTIAL);

		const result = await scrtLink(token).createSecret('hello');

		expect(result).toEqual({ error: 'API access requires a premium plan.' });
	});
});
