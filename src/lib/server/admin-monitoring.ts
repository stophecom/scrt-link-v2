// Operations data for admin Monitoring: live checks of the services the platform
// depends on, the nightly job, Stripe webhooks, email, rate limiting, the database
// and admin actions. Server only.
//
// Health checks call the real services with a short timeout and report a status and
// a short detail. They never return credentials, request data or raw provider
// responses: an error shows its message only.

import { HeadBucketCommand } from '@aws-sdk/client-s3';
import { sql } from 'drizzle-orm';

import { UsageMetric } from '#lib/data/usage.ts';
import { s3Client } from '#lib/s3.ts';
import {
	BREVO_API,
	BREVO_WEBHOOK_SECRET,
	MFA_ENCRYPTION_KEY,
	VERCEL_API_TOKEN,
	VERCEL_PROJECT_ID,
	VERCEL_TEAM_ID
} from '$app/env/private';
import { PUBLIC_S3_BUCKET } from '$app/env/public';

import { isAgentAccessDisabledGlobally } from './agent-kill-switch';
import { db } from './db';
import stripe from './stripe';

type Row = Record<string, unknown>;
const toNumber = (value: unknown) => Number(value ?? 0);
const toDate = (value: unknown) =>
	value instanceof Date ? value : value ? new Date(String(value)) : null;

/** Without a nightly run for this long, the job counts as stalled. */
export const CRON_STALE_HOURS = 26;
/** A run still `running` after this long died without recording its end. */
const CRON_RUN_TIMEOUT_MINUTES = 30;
/** A Stripe webhook still `received` after this long was never processed. */
const WEBHOOK_STUCK_MINUTES = 10;
const CHECK_TIMEOUT_MS = 4000;

// --- Health checks ---

export type HealthStatus = 'ok' | 'warning' | 'down' | 'not_configured';
export type HealthCheck = {
	name: string;
	status: HealthStatus;
	latencyMs: number | null;
	detail: string;
};

// Providers echo parts of a rejected credential in their errors (Stripe: "Invalid API
// Key provided: sk_test_*ummy"). Those never reach the page, not even masked.
const CREDENTIAL = /\b(?:sk|rk|pk|whsec)_(?:live|test)_\S+|\bxkeysib-\S+|\bBearer\s+\S+/gi;

/** An error's message for the page: credentials redacted, at most 160 characters. */
export const errorMessage = (error: unknown) =>
	(error instanceof Error ? error.message : String(error))
		.replace(CREDENTIAL, '[redacted]')
		.slice(0, 160);

const withTimeout = <T>(promise: Promise<T>) =>
	Promise.race([
		promise,
		new Promise<never>((_, reject) =>
			setTimeout(
				() => reject(new Error(`No answer within ${CHECK_TIMEOUT_MS / 1000} s`)),
				CHECK_TIMEOUT_MS
			)
		)
	]);

/** Times a check; a throw is "down" with the error message as detail. */
const check = async (
	name: string,
	run: () => Promise<{ status?: HealthStatus; detail: string }>
): Promise<HealthCheck> => {
	const started = performance.now();
	try {
		const result = await withTimeout(run());
		return {
			name,
			status: result.status ?? 'ok',
			latencyMs: Math.round(performance.now() - started),
			detail: result.detail
		};
	} catch (error) {
		return {
			name,
			status: 'down',
			latencyMs: Math.round(performance.now() - started),
			detail: errorMessage(error)
		};
	}
};

const notConfigured = (name: string, detail: string): HealthCheck => ({
	name,
	status: 'not_configured',
	latencyMs: null,
	detail
});

/** Runs `SELECT 1` against Postgres. Also behind the public /api/health. */
export const checkDatabase = () =>
	check('Database', async () => {
		await db.execute(sql`SELECT 1`);
		return { detail: 'Query answered' };
	});

/** Sends HeadBucket for the file bucket. Also behind the public /api/health. */
export const checkStorage = () =>
	check('File storage (S3)', async () => {
		await s3Client.send(new HeadBucketCommand({ Bucket: PUBLIC_S3_BUCKET }));
		return { detail: `Bucket ${PUBLIC_S3_BUCKET} reachable` };
	});

const checkStripe = () =>
	check('Stripe', async () => {
		const events = await stripe.events.list({ limit: 1 });
		const latest = events.data[0];
		return {
			detail: latest
				? `Latest event ${new Date(latest.created * 1000).toISOString()}`
				: 'API reachable, no events'
		};
	});

type BrevoAccount = { plan?: { type?: string; credits?: number; creditsType?: string }[] };

const checkBrevo = () =>
	BREVO_API
		? check('Email (Brevo)', async () => {
				const response = await fetch('https://api.brevo.com/v3/account', {
					headers: { 'api-key': BREVO_API, accept: 'application/json' },
					signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
				});
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				const account = (await response.json()) as BrevoAccount;
				const emailPlan = account.plan?.find((plan) => plan.creditsType === 'sendLimit');
				if (!emailPlan) return { detail: 'API reachable' };
				const credits = emailPlan.credits ?? 0;
				return {
					status: credits < 100 ? 'warning' : 'ok',
					detail: `${credits.toLocaleString('en')} email credits left (${emailPlan.type ?? 'plan'})`
				};
			})
		: Promise.resolve(notConfigured('Email (Brevo)', 'BREVO_API is not set'));

type VercelDeployment = { state?: string; readyState?: string; created?: number; url?: string };

const checkVercel = () =>
	VERCEL_API_TOKEN && VERCEL_PROJECT_ID
		? check('Hosting (Vercel)', async () => {
				const params = new URLSearchParams({
					projectId: VERCEL_PROJECT_ID,
					target: 'production',
					limit: '1'
				});
				if (VERCEL_TEAM_ID) params.set('teamId', VERCEL_TEAM_ID);
				const response = await fetch(`https://api.vercel.com/v6/deployments?${params}`, {
					headers: { authorization: `Bearer ${VERCEL_API_TOKEN}` },
					signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
				});
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				const { deployments } = (await response.json()) as { deployments?: VercelDeployment[] };
				const latest = deployments?.[0];
				if (!latest) return { status: 'warning', detail: 'No production deployment found' };
				const state = latest.readyState ?? latest.state ?? 'UNKNOWN';
				const when = latest.created ? new Date(latest.created).toISOString() : 'unknown time';
				return {
					status: state === 'READY' ? 'ok' : state === 'ERROR' ? 'down' : 'warning',
					detail: `Latest production deployment ${state.toLowerCase()} (${when})`
				};
			})
		: Promise.resolve(
				notConfigured('Hosting (Vercel)', 'VERCEL_API_TOKEN or VERCEL_PROJECT_ID is not set')
			);

/** Live checks of every service the platform depends on, run in parallel. */
export const runHealthChecks = () =>
	Promise.all([checkDatabase(), checkStorage(), checkStripe(), checkBrevo(), checkVercel()]);

// --- Nightly job ---

export const getCronRuns = async (limit = 14) => {
	const rows = await db.execute<Row>(sql`
		SELECT id, job, status, started_at, finished_at, summary FROM cron_run
		ORDER BY started_at DESC LIMIT ${limit}`);
	const now = Date.now();
	return rows.map((row) => {
		const startedAt = toDate(row.started_at)!;
		const finishedAt = toDate(row.finished_at);
		const status = String(row.status);
		// A run that never recorded its end crashed (timeout, unhandled error).
		const crashed =
			status === 'running' && now - startedAt.getTime() > CRON_RUN_TIMEOUT_MINUTES * 60_000;
		return {
			id: String(row.id),
			job: String(row.job),
			status: crashed ? 'failed' : status,
			startedAt,
			durationMs: finishedAt ? finishedAt.getTime() - startedAt.getTime() : null,
			summary: (row.summary ?? {}) as Record<string, unknown>
		};
	});
};

// --- Stripe webhooks ---

export const getWebhookHealth = async () => {
	const [counts] = await db.execute<Row>(sql`
		SELECT count(*) FILTER (WHERE status = 'processed') AS processed,
			count(*) FILTER (WHERE status = 'failed') AS failed,
			count(*) FILTER (WHERE status = 'received'
				AND created_at < now() - ${sql.raw(`interval '${WEBHOOK_STUCK_MINUTES} minutes'`)}) AS stuck,
			max(created_at) AS last_received
		FROM stripe_webhook_event WHERE created_at > now() - interval '7 days'`);
	const recentFailures = await db.execute<Row>(sql`
		SELECT event_id, type, error, customer_id, created_at FROM stripe_webhook_event
		WHERE status = 'failed' OR (status = 'received'
			AND created_at < now() - ${sql.raw(`interval '${WEBHOOK_STUCK_MINUTES} minutes'`)})
		ORDER BY created_at DESC LIMIT 10`);
	const types = await db.execute<Row>(sql`
		SELECT type AS label, count(*) AS value FROM stripe_webhook_event
		WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
	return {
		processed: toNumber(counts?.processed),
		failed: toNumber(counts?.failed),
		stuck: toNumber(counts?.stuck),
		lastReceivedAt: toDate(counts?.last_received),
		recentFailures: recentFailures.map((row) => ({
			eventId: String(row.event_id),
			type: String(row.type),
			error: row.error ? String(row.error).slice(0, 200) : null,
			customerId: row.customer_id ? String(row.customer_id) : null,
			createdAt: toDate(row.created_at)!
		})),
		types: types.map((row) => ({ label: String(row.label), value: toNumber(row.value) }))
	};
};

// --- Usage-based signals (email, rate limiting) ---

/** Daily counts of a usage metric over the last `days` days, split by dimension. */
const dailyUsage = async (metric: string, days: number) => {
	const rows = await db.execute<Row>(sql`
		WITH days AS (
			SELECT generate_series(current_date - ${days - 1}::integer, current_date, interval '1 day')::date AS day
		)
		SELECT to_char(days.day, 'YYYY-MM-DD"T"HH24:MI') AS at, u.dimension, coalesce(sum(u.count), 0) AS n
		FROM days LEFT JOIN usage_counter u
			ON u.metric = ${metric} AND (u.hour AT TIME ZONE 'UTC')::date = days.day
		GROUP BY days.day, u.dimension ORDER BY days.day`);
	const points = new Map<string, Record<string, number>>();
	for (const row of rows) {
		const key = String(row.at);
		const point = points.get(key) ?? {};
		if (row.dimension !== null) point[String(row.dimension)] = toNumber(row.n);
		points.set(key, point);
	}
	return [...points].map(([at, values]) => ({ at, values }));
};

export const getEmailHealth = async () => {
	const days = await dailyUsage(UsageMetric.EMAIL, 14);
	return days.map(({ at, values }) => ({ at, sent: values.sent ?? 0, failed: values.failed ?? 0 }));
};

export const getRateLimiting = async () => {
	const [days, [active], reasons] = await Promise.all([
		dailyUsage(UsageMetric.RATE_LIMITED, 14),
		db.execute<Row>(sql`SELECT count(*) AS n FROM rate_limit WHERE expires_at > now()`),
		db.execute<Row>(sql`
			SELECT dimension AS label, sum(count) AS value FROM usage_counter
			WHERE metric = ${UsageMetric.RATE_LIMITED} AND hour > now() - interval '7 days'
			GROUP BY 1 ORDER BY 2 DESC`)
	]);
	return {
		series: days.map(({ at, values }) => ({
			at,
			blocked: Object.values(values).reduce((sum, value) => sum + value, 0)
		})),
		activeEntries: toNumber(active?.n),
		reasons: reasons.map((row) => ({ label: String(row.label) || '—', value: toNumber(row.value) }))
	};
};

// --- Database ---

export const getDatabaseHealth = async () => {
	const [[size], tables] = await Promise.all([
		db.execute<Row>(sql`SELECT pg_database_size(current_database()) AS bytes`),
		db.execute<Row>(sql`
			SELECT c.relname AS name, pg_total_relation_size(c.oid) AS bytes,
				greatest(c.reltuples, 0)::bigint AS rows
			FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname = 'public' AND c.relkind = 'r'
			ORDER BY 2 DESC LIMIT 12`)
	]);
	return {
		bytes: toNumber(size?.bytes),
		tables: tables.map((row) => ({
			name: String(row.name),
			bytes: toNumber(row.bytes),
			rows: toNumber(row.rows)
		}))
	};
};

/** Things waiting for the nightly cleanup or for someone: should stay near zero. */
export const getBacklog = async () => {
	const [row] = await db.execute<Row>(sql`
		SELECT
			(SELECT count(*) FROM secret WHERE retrieved_at < now() - interval '7 days'
				OR expires_at < now() - interval '7 days') AS secrets_due,
			(SELECT count(*) FROM secret WHERE retrieved_at IS NULL AND expires_at > now()) AS secrets_pending,
			(SELECT count(*) FROM email_verification_request WHERE expires_at < now()) AS verifications_expired,
			(SELECT count(*) FROM session WHERE expires_at > now()) AS sessions,
			(SELECT count(*) FROM user_mfa WHERE locked_until > now()) AS mfa_locked,
			(SELECT count(*) FROM user_mfa WHERE failed_attempts > 0 AND enabled_at IS NOT NULL) AS mfa_failing`);
	return {
		secretsDue: toNumber(row?.secrets_due),
		secretsPending: toNumber(row?.secrets_pending),
		verificationsExpired: toNumber(row?.verifications_expired),
		activeSessions: toNumber(row?.sessions),
		mfaLocked: toNumber(row?.mfa_locked),
		mfaFailing: toNumber(row?.mfa_failing)
	};
};

// --- Configuration ---

/** Which switches and optional settings are on. Booleans only: never a value. */
export const getConfiguration = () => [
	{
		label: 'AI agent access',
		value: isAgentAccessDisabledGlobally() ? 'Switched off for everyone' : 'Allowed',
		warning: isAgentAccessDisabledGlobally()
	},
	{
		label: 'Two-factor encryption key',
		value: MFA_ENCRYPTION_KEY ? 'Set' : 'Missing',
		warning: !MFA_ENCRYPTION_KEY
	},
	{
		label: 'Brevo webhook secret',
		value: BREVO_WEBHOOK_SECRET ? 'Set' : 'Missing (unsubscribes are not synced)',
		warning: !BREVO_WEBHOOK_SECRET
	}
];

// --- Admin actions ---

/** Recent platform admin actions (`admin.*` audit events), newest first. */
export const getAdminActions = async (limit = 20) => {
	const rows = await db.execute<Row>(sql`
		SELECT id, action, actor_email, actor_user_id, target_type, target_label, target_id, metadata, occurred_at,
			country, client
		FROM audit_event WHERE organization_id IS NULL AND action LIKE 'admin.%'
		ORDER BY occurred_at DESC LIMIT ${limit}`);
	return rows.map((row) => ({
		id: String(row.id),
		action: String(row.action),
		actorEmail: row.actor_email ? String(row.actor_email) : null,
		actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
		targetType: row.target_type ? String(row.target_type) : null,
		targetLabel: row.target_label ? String(row.target_label) : null,
		targetId: row.target_id ? String(row.target_id) : null,
		metadata: (row.metadata ?? {}) as Record<string, unknown>,
		occurredAt: toDate(row.occurred_at)!,
		country: row.country ? String(row.country) : null,
		client: row.client ? String(row.client) : null
	}));
};
