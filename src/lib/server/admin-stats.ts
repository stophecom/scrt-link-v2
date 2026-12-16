// Platform usage for the admin area (Overview, Stats): counts over a period, the
// same counts for the period before, time series per chart bucket and breakdowns.
// Server only. Numbers about the platform, never lists of people.
//
// Sources: `usage_counter` (events counted as they happen, see #lib/server/usage),
// `user_active_day` (active users), `user` and `organization` (signups, new
// organizations), `stripe_webhook_event` (subscriptions) and current state for
// snapshots (tiers, adoption).

import { type SQL, sql } from 'drizzle-orm';

import { ADMIN_TIME_ZONE, type Bucket, percentChange, type Period } from '#lib/admin/period.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { UsageMetric } from '#lib/data/usage.ts';

import { isUsableApiKey } from './api-keys';
import { db } from './db';
import { ACTIVE_DAY_RETENTION_DAYS } from './usage';

type Row = Record<string, unknown>;
const toNumber = (value: unknown) => Number(value ?? 0);
// postgres.js wants strings in raw SQL: send an ISO instant, cast in the database.
const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;
// `user.created_at` and `last_login_at` are UTC timestamps without a time zone.
const userCreatedAt = sql`("user"."created_at" AT TIME ZONE 'UTC')`;

type Window = { from: Date; to: Date };

// --- Sources ---

/** A countable thing: SQL that yields `ts` (timestamptz) and `n` per row, within a window. */
type Source = (window: Window) => SQL;

const usage =
	(metric: string): Source =>
	({ from, to }) => sql`
		SELECT hour AS ts, count AS n FROM usage_counter
		WHERE metric = ${metric} AND hour >= ${at(from)} AND hour < ${at(to)}`;

const SOURCES = {
	signups: ({ from, to }) => sql`
		SELECT ${userCreatedAt} AS ts, 1 AS n FROM "user"
		WHERE ${userCreatedAt} >= ${at(from)} AND ${userCreatedAt} < ${at(to)}`,
	signins: usage(UsageMetric.USER_SIGNED_IN),
	secrets: usage(UsageMetric.SECRET_CREATED),
	retrieved: usage(UsageMetric.SECRET_RETRIEVED),
	requests: usage(UsageMetric.SECRET_REQUEST_CREATED),
	responses: usage(UsageMetric.SECRET_REQUEST_RESPONDED),
	organizations: ({ from, to }) => sql`
		SELECT created_at AS ts, 1 AS n FROM organization
		WHERE created_at >= ${at(from)} AND created_at < ${at(to)}`,
	subscriptions: ({ from, to }) => sql`
		SELECT created_at AS ts, 1 AS n FROM stripe_webhook_event
		WHERE type = 'customer.subscription.created' AND status = 'processed'
			AND created_at >= ${at(from)} AND created_at < ${at(to)}`,
	cancellations: ({ from, to }) => sql`
		SELECT created_at AS ts, 1 AS n FROM stripe_webhook_event
		WHERE type = 'customer.subscription.deleted' AND status = 'processed'
			AND created_at >= ${at(from)} AND created_at < ${at(to)}`
} satisfies Record<string, Source>;

export type SeriesKey = keyof typeof SOURCES;
const SERIES_KEYS = Object.keys(SOURCES) as SeriesKey[];

const totalOf = async (source: Source, window: Window) => {
	const [row] = await db.execute<Row>(
		sql`SELECT coalesce(sum(n), 0) AS total FROM (${source(window)}) s`
	);
	return toNumber(row?.total);
};

/**
 * Distinct users who signed in on a day within the window. Days are ADMIN_TIME_ZONE
 * calendar days (as `tryRecordActiveDay` records them): from the day `from` falls on
 * to the day just before `to`, so a period and the one before it share no day.
 */
const activeUsers = async ({ from, to }: Window) => {
	const [row] = await db.execute<Row>(sql`
		SELECT count(DISTINCT user_id) AS total FROM user_active_day
		WHERE day >= (${at(from)} AT TIME ZONE ${ADMIN_TIME_ZONE})::date
			AND day <= ((${at(to)} - interval '1 millisecond') AT TIME ZONE ${ADMIN_TIME_ZONE})::date`);
	return toNumber(row?.total);
};

/** Whether `user_active_day` still holds the days of a window starting at `from`. */
const activeDaysKept = (from: Date) =>
	from.getTime() >= Date.now() - (ACTIVE_DAY_RETENTION_DAYS - 1) * 86_400_000;

// --- KPIs ---

export type Kpi = {
	key: SeriesKey | 'active';
	label: string;
	hint: string;
	value: number;
	previous: number | null;
	change: number | null;
};

const KPI_DEFINITIONS: { key: Kpi['key']; label: string; hint: string }[] = [
	{ key: 'signups', label: 'New users', hint: 'Accounts created' },
	{ key: 'active', label: 'Active users', hint: 'Different people who signed in' },
	{ key: 'secrets', label: 'Secrets created', hint: 'Secret links of every type' },
	{ key: 'retrieved', label: 'Secrets retrieved', hint: 'Secrets that reached their view limit' },
	{ key: 'requests', label: 'Secret requests', hint: 'Requests sent out' },
	{ key: 'responses', label: 'Responses', hint: 'Secret requests answered' },
	{ key: 'organizations', label: 'New organizations', hint: 'Organizations created' },
	{ key: 'subscriptions', label: 'New subscriptions', hint: 'Stripe subscriptions started' }
];

const kpiValue = (key: Kpi['key'], window: Window) =>
	key === 'active' ? activeUsers(window) : totalOf(SOURCES[key], window);

/** The headline numbers of a period, each with the previous period's value. */
export const getKpis = async (
	period: Pick<Period, 'from' | 'to' | 'previous'>,
	keys?: Kpi['key'][]
) => {
	const definitions = keys
		? KPI_DEFINITIONS.filter((definition) => keys.includes(definition.key))
		: KPI_DEFINITIONS;
	return Promise.all(
		definitions.map(async (definition): Promise<Kpi> => {
			const [value, previous] = await Promise.all([
				kpiValue(definition.key, period),
				// Active days past retention are gone: no comparison rather than a false one.
				period.previous && (definition.key !== 'active' || activeDaysKept(period.previous.from))
					? kpiValue(definition.key, period.previous)
					: null
			]);
			return { ...definition, value, previous, change: percentChange(value, previous) };
		})
	);
};

// --- Time series ---

export type SeriesPoint = { at: string } & Record<SeriesKey, number>;

/** Bucket starts of a period, as ADMIN_TIME_ZONE wall-clock text ("2026-12-13T14:00"). */
const bucketStarts = async ({ from, to }: Window, bucket: Bucket) => {
	const unit = sql.raw(`'${bucket}'`);
	const rows = await db.execute<Row>(sql`
		SELECT to_char(b, 'YYYY-MM-DD"T"HH24:MI') AS at FROM generate_series(
			date_trunc(${unit}, ${at(from)} AT TIME ZONE ${ADMIN_TIME_ZONE}),
			date_trunc(${unit}, (${at(to)} - interval '1 millisecond') AT TIME ZONE ${ADMIN_TIME_ZONE}),
			${sql.raw(`'1 ${bucket}'::interval`)}
		) AS b`);
	return rows.map((row) => String(row.at));
};

const bucketed = async (source: Source, window: Window, bucket: Bucket) => {
	const unit = sql.raw(`'${bucket}'`);
	const rows = await db.execute<Row>(sql`
		SELECT to_char(date_trunc(${unit}, ts AT TIME ZONE ${ADMIN_TIME_ZONE}), 'YYYY-MM-DD"T"HH24:MI') AS at,
			sum(n) AS n
		FROM (${source(window)}) s GROUP BY 1`);
	return new Map(rows.map((row) => [String(row.at), toNumber(row.n)]));
};

/** One point per bucket of the period (empty buckets are zero) for every series. */
export const getSeries = async (period: Period): Promise<SeriesPoint[]> => {
	const [starts, ...maps] = await Promise.all([
		bucketStarts(period, period.bucket),
		...SERIES_KEYS.map((key) => bucketed(SOURCES[key], period, period.bucket))
	]);
	return starts.map((start) => {
		const point = { at: start } as SeriesPoint;
		SERIES_KEYS.forEach((key, index) => (point[key] = maps[index].get(start) ?? 0));
		return point;
	});
};

// --- Breakdowns ---

export type Bar = { label: string; value: number };

/** A usage metric split by its dimension within a window, largest first. */
export const getUsageBreakdown = async (metric: string, { from, to }: Window): Promise<Bar[]> => {
	const rows = await db.execute<Row>(sql`
		SELECT dimension AS label, sum(count) AS value FROM usage_counter
		WHERE metric = ${metric} AND hour >= ${at(from)} AND hour < ${at(to)}
		GROUP BY dimension ORDER BY 2 DESC, 1`);
	return rows.map((row) => ({ label: String(row.label) || '—', value: toNumber(row.value) }));
};

/**
 * How far the accounts created in the window got: verified their email, set up
 * encryption, created a secret, pay (personally or through an organization).
 */
export const getSignupFunnel = async ({ from, to }: Window): Promise<Bar[]> => {
	const [row] = await db.execute<Row>(sql`
		SELECT count(*) AS signed_up,
			count(*) FILTER (WHERE u.email_verified) AS verified,
			count(*) FILTER (WHERE u.encryption_enabled) AS encryption,
			count(*) FILTER (WHERE coalesce(s.total_secrets, 0) + coalesce(s.total_secret_requests, 0) > 0) AS activated,
			count(*) FILTER (WHERE u."subscriptionTier" <> ${TierOptions.CONFIDENTIAL} OR EXISTS (
				SELECT 1 FROM membership m JOIN organization o ON o.id = m.organization_id
				WHERE m.user_id = u.id AND o.subscription_tier <> ${TierOptions.CONFIDENTIAL}
			)) AS paying
		FROM "user" u LEFT JOIN stats s ON s.user_id = u.id
		WHERE (u.created_at AT TIME ZONE 'UTC') >= ${at(from)} AND (u.created_at AT TIME ZONE 'UTC') < ${at(to)}`);
	return [
		{ label: 'Signed up', value: toNumber(row?.signed_up) },
		{ label: 'Verified email', value: toNumber(row?.verified) },
		{ label: 'Set up encryption', value: toNumber(row?.encryption) },
		{ label: 'Created a secret or request', value: toNumber(row?.activated) },
		{ label: 'Paying', value: toNumber(row?.paying) }
	];
};

// --- Snapshots (current state) ---

// The plan column is "subscriptionTier" on users and subscription_tier on organizations.
const tierRows = async (table: SQL, column: SQL) => {
	const rows = await db.execute<Row>(sql`
		SELECT coalesce(${column}::text, ${TierOptions.CONFIDENTIAL}) AS label, count(*) AS value
		FROM ${table} GROUP BY 1`);
	const order = Object.values(TierOptions) as string[];
	return rows
		.map((row) => ({ label: String(row.label), value: toNumber(row.value) }))
		.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
};

/** Users and organizations per plan, now. */
export const getTierSnapshot = async () => {
	const [users, organizations] = await Promise.all([
		tierRows(sql`"user"`, sql`"subscriptionTier"`),
		tierRows(sql`organization`, sql`subscription_tier`)
	]);
	return { users, organizations };
};

/** Share of all users with a feature on, now (0–100). */
export const getAdoption = async (): Promise<Bar[]> => {
	const [row] = await db.execute<Row>(sql`
		SELECT count(*) AS total,
			count(*) FILTER (WHERE u.email_verified) AS verified,
			count(*) FILTER (WHERE u.encryption_enabled) AS encryption,
			count(*) FILTER (WHERE mfa.enabled_at IS NOT NULL) AS mfa,
			count(*) FILTER (WHERE u.google_id IS NOT NULL) AS google,
			count(*) FILTER (WHERE u.marketing_opt_in) AS marketing,
			(SELECT count(DISTINCT user_id) FROM api_key
				WHERE ${isUsableApiKey()}) AS api,
			(SELECT count(DISTINCT user_id) FROM membership) AS organization
		FROM "user" u LEFT JOIN user_mfa mfa ON mfa.user_id = u.id`);
	const total = toNumber(row?.total);
	const share = (value: unknown) => (total ? Math.round((toNumber(value) / total) * 1000) / 10 : 0);
	return [
		{ label: 'Verified email', value: share(row?.verified) },
		{ label: 'Encryption', value: share(row?.encryption) },
		{ label: 'Two-factor auth', value: share(row?.mfa) },
		{ label: 'Google sign-in', value: share(row?.google) },
		{ label: 'In an organization', value: share(row?.organization) },
		{ label: 'API key', value: share(row?.api) },
		{ label: 'Marketing opt-in', value: share(row?.marketing) }
	];
};

/** Everything ever created, from the running totals in `stats`. */
export const getLifetimeTotals = async () => {
	const [row] = await db.execute<Row>(sql`
		SELECT total_secrets, text_secrets, file_secrets, redirect_secrets, snap_secrets,
			neogram_secrets, total_secret_requests
		FROM stats WHERE scope = 'global' LIMIT 1`);
	const [counts] = await db.execute<Row>(sql`
		SELECT (SELECT count(*) FROM "user") AS users,
			(SELECT count(*) FROM organization) AS organizations,
			(SELECT count(*) FROM white_label_site WHERE published) AS white_label_sites`);
	return {
		secrets: toNumber(row?.total_secrets),
		secretRequests: toNumber(row?.total_secret_requests),
		users: toNumber(counts?.users),
		organizations: toNumber(counts?.organizations),
		whiteLabelSites: toNumber(counts?.white_label_sites),
		secretTypes: [
			{ label: 'Text', value: toNumber(row?.text_secrets) },
			{ label: 'File', value: toNumber(row?.file_secrets) },
			{ label: 'Redirect', value: toNumber(row?.redirect_secrets) },
			{ label: 'Snap', value: toNumber(row?.snap_secrets) },
			{ label: 'Neogram', value: toNumber(row?.neogram_secrets) }
		].sort((a, b) => b.value - a.value)
	};
};

/** Paying accounts now: users on a paid plan and organizations on one. */
export const getPayingCounts = async () => {
	const [row] = await db.execute<Row>(sql`
		SELECT (SELECT count(*) FROM "user" WHERE "subscriptionTier" <> ${TierOptions.CONFIDENTIAL}) AS users,
			(SELECT count(*) FROM organization WHERE subscription_tier <> ${TierOptions.CONFIDENTIAL}) AS organizations`);
	return { users: toNumber(row?.users), organizations: toNumber(row?.organizations) };
};

/** The oldest recorded activity, where "all time" starts. */
export const getFirstActivity = async () => {
	const [row] = await db.execute<Row>(sql`
		SELECT least(
			(SELECT min(${userCreatedAt}) FROM "user"),
			(SELECT min(hour) FROM usage_counter)
		) AS first`);
	if (!row?.first) return null;
	return row.first instanceof Date ? row.first : new Date(String(row.first));
};
