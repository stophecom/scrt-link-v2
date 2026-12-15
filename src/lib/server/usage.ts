// Platform usage counters: how often something happens per hour, for the admin
// Stats page. Server only.
//
// Counts, never identities: a row says "12 text secrets were created between 14:00
// and 15:00", not by whom. The one per-user record is `user_active_day` (the days a
// user signed in, without times), which "active users" needs to count people once.
//
// Recording must never break what it counts: outside a transaction, failures are
// logged and swallowed. Inside one, the caller's transaction decides.

import { sql } from 'drizzle-orm';

import { ADMIN_TIME_ZONE } from '#lib/admin/period.ts';
import type { UsageMetric } from '#lib/data/usage.ts';

import { db } from './db';
import { usageCounter, userActiveDay } from './db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Transaction;

/**
 * Days of `user_active_day` kept: a year and a month. The 12-month range shows active
 * users but, beyond this, no comparison with the year before.
 */
export const ACTIVE_DAY_RETENTION_DAYS = 400;

// --- Recording ---

/** Adds `count` to a metric for the current hour. Throws on database errors. */
export const recordUsage = async (
	metric: UsageMetric,
	{ dimension = '', count = 1 }: { dimension?: string; count?: number } = {},
	executor: Executor = db
) => {
	await executor
		.insert(usageCounter)
		.values({ hour: sql`date_trunc('hour', now())`, metric, dimension, count })
		.onConflictDoUpdate({
			target: [usageCounter.hour, usageCounter.metric, usageCounter.dimension],
			set: { count: sql`${usageCounter.count} + ${count}` }
		});
};

/** Like recordUsage, but logs and swallows errors: for counting outside a transaction. */
export const tryRecordUsage = async (...args: Parameters<typeof recordUsage>) => {
	try {
		await recordUsage(...args);
	} catch (error) {
		console.error(`[usage] could not record ${args[0]}`, error);
	}
};

/** Marks today (in ADMIN_TIME_ZONE, the dashboards' days) as a day the user signed in. Logs and swallows errors. */
export const tryRecordActiveDay = async (userId: string) => {
	try {
		await db
			.insert(userActiveDay)
			.values({ userId, day: sql`(now() AT TIME ZONE ${ADMIN_TIME_ZONE})::date` })
			.onConflictDoNothing();
	} catch (error) {
		console.error('[usage] could not record active day', error);
	}
};

// --- Retention ---

/** Deletes active days past retention. Returns how many rows were deleted. */
export const deleteExpiredActiveDays = async () => {
	const deleted = await db
		.delete(userActiveDay)
		.where(
			sql`${userActiveDay.day} < (now() AT TIME ZONE 'UTC')::date - ${ACTIVE_DAY_RETENTION_DAYS}::integer`
		)
		.returning({ userId: userActiveDay.userId });
	return deleted.length;
};
