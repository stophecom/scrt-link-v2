import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { db } from '$lib/server/db';
import { secret as secretTable } from '$lib/server/db/schema';

import { makeEvent } from '../../../../test/integration/event';
import { createSecret, createWhiteLabelSite } from '../../../../test/integration/factories';

vi.mock('$lib/server/transactional-email', () => ({ sendReadReceiptEmail: vi.fn() }));

const { actions } = await import('./+page.server');

const MAX_PASSWORD_ATTEMPTS = 5;
const PASSWORD = 'correct horse battery';

type RevealResult = { status?: number; meta?: string; content?: string };

const reveal = async (form: Record<string, string>, locals = {}) => {
	const { event } = makeEvent({ url: 'http://localhost:5173/s', form, locals });
	return (await actions.default(event as never)) as RevealResult;
};

const isRevealed = (result: RevealResult) => result.content !== undefined && !result.status;

const getRow = async (secretIdHash: string) => {
	const [row] = await db
		.select()
		.from(secretTable)
		.where(eq(secretTable.secretIdHash, secretIdHash));
	return row;
};

describe('reveal secret: view limits', () => {
	test('a single-view secret is served once, then gone', async () => {
		const { secretIdHash } = await createSecret();

		const first = await reveal({ secretIdHash });
		expect(first).toMatchObject({ meta: 'encrypted-meta', content: 'encrypted-content' });

		const second = await reveal({ secretIdHash });
		expect(second.status).toBe(401);

		const row = await getRow(secretIdHash);
		expect(row.viewCount).toBe(1);
		expect(row.retrievedAt).not.toBeNull();
	});

	test('a three-view secret is served exactly three times', async () => {
		const { secretIdHash } = await createSecret({ viewLimit: 3 });

		const results = [];
		for (let i = 0; i < 4; i++) results.push(await reveal({ secretIdHash }));

		expect(results.map(isRevealed)).toEqual([true, true, true, false]);
		const row = await getRow(secretIdHash);
		expect(row.viewCount).toBe(3);
		expect(row.retrievedAt).not.toBeNull();
	});

	test('concurrent reveals of a single-view secret succeed exactly once', async () => {
		const { secretIdHash } = await createSecret();

		const results = await Promise.all(Array.from({ length: 10 }, () => reveal({ secretIdHash })));

		expect(results.filter(isRevealed)).toHaveLength(1);
		expect((await getRow(secretIdHash)).viewCount).toBe(1);
	});

	test('an expired secret is not served and no view is counted', async () => {
		const { secretIdHash } = await createSecret({ expiresAt: new Date(Date.now() - 1000) });

		const result = await reveal({ secretIdHash });

		expect(result.status).toBe(401);
		expect((await getRow(secretIdHash)).viewCount).toBe(0);
	});
});

describe('reveal secret: origin binding', () => {
	test('a tenant secret is not served on the main app', async () => {
		const site = await createWhiteLabelSite();
		const { secretIdHash } = await createSecret({ whiteLabelSiteId: site.id });

		await expect(reveal({ secretIdHash })).rejects.toMatchObject({ status: 400 });
		expect((await getRow(secretIdHash)).viewCount).toBe(0);
	});

	test('a main-app secret is not served on a tenant', async () => {
		const site = await createWhiteLabelSite();
		const { secretIdHash } = await createSecret();

		await expect(reveal({ secretIdHash }, { whiteLabelSite: site })).rejects.toMatchObject({
			status: 400
		});
		expect((await getRow(secretIdHash)).viewCount).toBe(0);
	});
});

describe('reveal secret: password protection', () => {
	test('the right password reveals the secret', async () => {
		const { secretIdHash } = await createSecret({ password: PASSWORD });

		expect(isRevealed(await reveal({ secretIdHash, password: PASSWORD }))).toBe(true);
	});

	test('omitting the password neither reveals nor burns a protected secret', async () => {
		// Without the check, anyone holding the link could burn the secret for its
		// real recipient and take the ciphertext away to guess the password offline,
		// outside the attempt limit.
		const { secretIdHash } = await createSecret({ password: PASSWORD });

		const result = await reveal({ secretIdHash });

		expect(result.status).toBe(401);
		expect(result.content).toBeUndefined();
		const row = await getRow(secretIdHash);
		expect(row.viewCount).toBe(0);
		expect(row.retrievedAt).toBeNull();

		// Still available to the recipient who knows the password.
		expect(isRevealed(await reveal({ secretIdHash, password: PASSWORD }))).toBe(true);
	});

	test(`allows exactly ${MAX_PASSWORD_ATTEMPTS} wrong guesses, then locks`, async () => {
		const { secretIdHash } = await createSecret({ password: PASSWORD });

		for (let i = 1; i <= MAX_PASSWORD_ATTEMPTS; i++) {
			const result = await reveal({ secretIdHash, password: `wrong-guess-${i}` });
			expect(result.status).toBe(401);
		}
		expect((await getRow(secretIdHash)).passwordAttempts).toBe(MAX_PASSWORD_ATTEMPTS);

		// Locked: even the right password no longer works.
		const locked = await reveal({ secretIdHash, password: PASSWORD });
		expect(locked.status).toBe(401);
		expect(locked.content).toBeUndefined();
	});

	test('the right password still works after fewer than the maximum wrong guesses', async () => {
		const { secretIdHash } = await createSecret({ password: PASSWORD });

		for (let i = 1; i < MAX_PASSWORD_ATTEMPTS; i++) {
			await reveal({ secretIdHash, password: `wrong-guess-${i}` });
		}

		expect(isRevealed(await reveal({ secretIdHash, password: PASSWORD }))).toBe(true);
	});

	test('parallel guesses cannot exceed the attempt limit', async () => {
		const { secretIdHash } = await createSecret({ password: PASSWORD });

		await Promise.all(
			Array.from({ length: 20 }, (_, i) => reveal({ secretIdHash, password: `parallel-${i}` }))
		);

		expect((await getRow(secretIdHash)).passwordAttempts).toBeLessThanOrEqual(
			MAX_PASSWORD_ATTEMPTS
		);
	});
});
