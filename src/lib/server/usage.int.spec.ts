// Integration tests for the usage counters behind admin Stats and Monitoring, and
// the cron run records. Real Postgres.

import { SecretType } from '@scrt-link/core';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { UsageMetric } from '#lib/data/usage.ts';
import { createUser, createWhiteLabelSite } from '#test/integration/factories.ts';

import { finishCronRun, startCronRun } from './cron-run';
import { db } from './db';
import { cronRun, usageCounter, userActiveDay } from './db/schema';
import { saveSecretRequest } from './secret-requests';
import { saveSecret } from './secrets';
import { deleteExpiredActiveDays, recordUsage, tryRecordActiveDay, tryRecordUsage } from './usage';

const counters = () =>
	db
		.select({
			metric: usageCounter.metric,
			dimension: usageCounter.dimension,
			count: usageCounter.count
		})
		.from(usageCounter)
		.orderBy(usageCounter.metric, usageCounter.dimension);

const secretInput = (
	overrides: Partial<Parameters<typeof saveSecret>[0]['secretRequest']> = {}
) => ({
	secretIdHash: crypto.randomUUID().replace(/-/g, '').padEnd(64, '0'),
	publicKey: 'public-key',
	meta: 'meta',
	content: 'content',
	expiresIn: 3_600_000,
	viewLimit: 1,
	...overrides
});

describe('recordUsage', () => {
	test('adds up events of the same hour, metric and dimension', async () => {
		await recordUsage(UsageMetric.SECRET_CREATED, { dimension: SecretType.TEXT });
		await recordUsage(UsageMetric.SECRET_CREATED, { dimension: SecretType.TEXT, count: 2 });
		await recordUsage(UsageMetric.SECRET_CREATED, { dimension: SecretType.FILE });
		await recordUsage(UsageMetric.USER_SIGNED_IN);

		expect(await counters()).toEqual([
			{ metric: UsageMetric.SECRET_CREATED, dimension: SecretType.FILE, count: 1 },
			{ metric: UsageMetric.SECRET_CREATED, dimension: SecretType.TEXT, count: 3 },
			{ metric: UsageMetric.USER_SIGNED_IN, dimension: '', count: 1 }
		]);
		const [{ hour }] = await db.select({ hour: usageCounter.hour }).from(usageCounter).limit(1);
		expect(hour.getUTCMinutes()).toBe(0);
		expect(hour.getUTCSeconds()).toBe(0);
	});

	test('concurrent events are all counted', async () => {
		await Promise.all(
			Array.from({ length: 20 }, () => recordUsage(UsageMetric.EMAIL, { dimension: 'sent' }))
		);

		expect(await counters()).toEqual([{ metric: UsageMetric.EMAIL, dimension: 'sent', count: 20 }]);
	});

	test('tryRecordUsage swallows database errors', async () => {
		// A NaN count violates the integer column; the caller must not notice.
		await expect(tryRecordUsage(UsageMetric.EMAIL, { count: Number.NaN })).resolves.toBeUndefined();
	});
});

describe('saveSecret', () => {
	test('counts the secret by type and channel', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite();

		await saveSecret({
			userId: owner.id,
			secretRequest: secretInput(),
			secretType: SecretType.FILE
		});
		await saveSecret({
			userId: owner.id,
			secretRequest: secretInput(),
			whiteLabelSiteId: site.id
		});

		expect(await counters()).toEqual([
			{ metric: UsageMetric.SECRET_CREATED, dimension: SecretType.FILE, count: 1 },
			{ metric: UsageMetric.SECRET_CREATED, dimension: SecretType.TEXT, count: 1 },
			{ metric: UsageMetric.SECRET_CREATED_VIA, dimension: 'web', count: 1 },
			{ metric: UsageMetric.SECRET_CREATED_VIA, dimension: 'white_label', count: 1 }
		]);
	});
});

describe('without the usage_counter table', () => {
	// Preview deployments share a database that doesn't get migrations: a missing
	// counter table must not lose a secret or a request.
	test('secrets and requests still save', async () => {
		const owner = await createUser();
		await db.execute(sql`ALTER TABLE usage_counter RENAME TO usage_counter_hidden`);
		try {
			await expect(
				saveSecret({ userId: owner.id, secretRequest: secretInput() })
			).resolves.toMatchObject({ receiptId: expect.any(String) });
			await expect(
				saveSecretRequest({
					userId: owner.id,
					data: {
						requestIdHash: 'a'.repeat(64),
						publicKey: 'p'.repeat(120),
						encryptedPrivateKey: 'k'.repeat(120),
						allowText: true,
						allowAttachment: false,
						expiresIn: 3_600_000
					}
				})
			).resolves.toMatchObject({ receiptId: expect.any(String) });
		} finally {
			await db.execute(sql`ALTER TABLE usage_counter_hidden RENAME TO usage_counter`);
		}
	});
});

describe('active days', () => {
	test('records a day once per user and drops days past retention', async () => {
		const account = await createUser();

		await tryRecordActiveDay(account.id);
		await tryRecordActiveDay(account.id);
		await db.insert(userActiveDay).values({ userId: account.id, day: '2020-01-01' });

		expect(await deleteExpiredActiveDays()).toBe(1);
		const days = await db
			.select({ day: userActiveDay.day })
			.from(userActiveDay)
			.where(eq(userActiveDay.userId, account.id));
		expect(days).toEqual([{ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
	});
});

describe('cron runs', () => {
	test('records a run with its outcome and keeps the newest runs only', async () => {
		await db.insert(cronRun).values(
			Array.from({ length: 95 }, (_, index) => ({
				job: 'nightly',
				status: 'succeeded' as const,
				startedAt: new Date(Date.UTC(2026, 0, 1) + index * 86_400_000)
			}))
		);

		const id = await startCronRun('nightly');
		await finishCronRun(id, { failed: true, summary: { deletedSecrets: 3, crmError: 'timeout' } });

		const [latest] = await db.select().from(cronRun).where(eq(cronRun.id, id!));
		expect(latest).toMatchObject({
			status: 'failed',
			summary: { deletedSecrets: 3, crmError: 'timeout' },
			finishedAt: expect.any(Date)
		});
		const [{ total }] = await db.execute<{ total: number }>(
			sql`SELECT count(*)::int AS total FROM cron_run WHERE job = 'nightly'`
		);
		expect(total).toBe(90);
	});
});
