import { exportPublicKey, generateKeyPair, sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { ReadReceiptOptions, SecretType, TierOptions } from '#lib/data/enums.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import { DAY } from '#lib/data/units.ts';
import { db } from '#lib/server/db/index.ts';
import { secret, userSettings } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { postSecret, saveSettings } = await import('./actions');

// The create-secret form hides options a plan doesn't include, but the action
// is a plain POST: these tests submit what a hand-crafted request could.
const secretForm = async (overrides: Record<string, string | number> = {}) => {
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

const post = async (tier: TierOptions, superform: Record<string, string | number>) => {
	const owner = await createUser({ subscriptionTier: tier });
	return (await invoke(postSecret, {
		superform,
		locals: { user: sessionUser(owner), effectiveTier: tier }
	})) as { status?: number };
};

const secretCount = async () => (await db.select().from(secret)).length;

describe('postSecret: plan limits are enforced on the server', () => {
	// Signed-out visitors get the anonymous limits the create form shows them,
	// not the free account's: the hook sets no tier for them.
	const postAnonymously = async (superform: Record<string, string | number>) =>
		(await invoke(postSecret, {
			superform,
			locals: { user: null, effectiveTier: null }
		})) as { status?: number };

	test('an anonymous visitor can create a Neogram', async () => {
		const result = await postAnonymously(await secretForm({ secretType: SecretType.NEOGRAM }));

		expect(result.status).toBeUndefined();
		expect(await secretCount()).toBe(1);
	});

	test('an anonymous visitor cannot create a redirect', async () => {
		const result = await postAnonymously(await secretForm({ secretType: SecretType.REDIRECT }));

		expect(result.status).toBe(403);
		expect(await secretCount()).toBe(0);
	});

	test('a free account can create a Neogram and a redirect', async () => {
		expect(
			(await post(TierOptions.CONFIDENTIAL, await secretForm({ secretType: SecretType.NEOGRAM })))
				.status
		).toBeUndefined();
		expect(
			(await post(TierOptions.CONFIDENTIAL, await secretForm({ secretType: SecretType.REDIRECT })))
				.status
		).toBeUndefined();
		expect(await secretCount()).toBe(2);
	});

	test('a free account can create a secret with the default options', async () => {
		const result = await post(TierOptions.CONFIDENTIAL, await secretForm());

		expect(result.status).toBeUndefined();
		expect(await secretCount()).toBe(1);
	});

	test('a free account cannot protect a secret with a password', async () => {
		const result = await post(TierOptions.CONFIDENTIAL, await secretForm({ password: 'hunter22' }));

		expect(result.status).toBe(403);
		expect(await secretCount()).toBe(0);
	});

	test('a free account cannot pick a longer expiry', async () => {
		const result = await post(TierOptions.CONFIDENTIAL, await secretForm({ expiresIn: 7 * DAY }));

		expect(result.status).toBe(403);
		expect(await secretCount()).toBe(0);
	});

	test('a paid plan cannot pick an expiry reserved for a higher plan', async () => {
		const result = await post(TierOptions.SECRET, await secretForm({ expiresIn: 30 * DAY }));

		expect(result.status).toBe(403);
	});

	test('a paid plan can use the options it includes', async () => {
		const result = await post(
			TierOptions.SECRET,
			await secretForm({ password: 'hunter22', expiresIn: 7 * DAY, viewLimit: 5 })
		);

		expect(result.status).toBeUndefined();
		expect(await secretCount()).toBe(1);
	});
});

describe('saveSettings: read receipts need a plan that includes them', () => {
	const save = async (tier: TierOptions, readReceiptOption: ReadReceiptOptions) => {
		const owner = await createUser({ subscriptionTier: tier });
		const result = (await invoke(saveSettings, {
			form: { readReceiptOption, email: owner.email },
			locals: { user: sessionUser(owner), effectiveTier: tier }
		})) as { status?: number };
		const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, owner.id));
		return { result, row };
	};

	test('a free account cannot turn on email read receipts', async () => {
		const { result, row } = await save(TierOptions.CONFIDENTIAL, ReadReceiptOptions.EMAIL);

		expect(result.status).toBe(403);
		expect(row?.readReceipt ?? ReadReceiptOptions.NONE).toBe(ReadReceiptOptions.NONE);
	});

	test('a free account can still save settings with read receipts off', async () => {
		const { result, row } = await save(TierOptions.CONFIDENTIAL, ReadReceiptOptions.NONE);

		expect(result.status).toBeUndefined();
		expect(row?.readReceipt).toBe(ReadReceiptOptions.NONE);
	});

	test('a paid account can turn on email read receipts', async () => {
		const { result, row } = await save(TierOptions.SECRET, ReadReceiptOptions.EMAIL);

		expect(result.status).toBeUndefined();
		expect(row?.readReceipt).toBe(ReadReceiptOptions.EMAIL);
	});
});
