// Marketing numbers for the admin area: where the accounts created in a period came
// from (`user.signup_attribution`, the utm_* parameters of the signup visit), how
// far each campaign's signups got, and marketing consent. Server only.

import { sql } from 'drizzle-orm';

import { ADMIN_TIME_ZONE, type Period } from '#lib/admin/period.ts';
import { TierOptions } from '#lib/data/enums.ts';

import type { Bar } from './admin-stats';
import { isWorkEmail } from './crm';
import { db } from './db';

type Row = Record<string, unknown>;
type Window = { from: Date; to: Date };
const toNumber = (value: unknown) => Number(value ?? 0);
const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/** Accounts created in the window, as a subquery `u` with the attribution fields. */
const cohort = ({ from, to }: Window) => sql`
	SELECT u.*,
		u.signup_attribution->>'source' AS utm_source,
		u.signup_attribution->>'medium' AS utm_medium,
		u.signup_attribution->>'campaign' AS utm_campaign
	FROM "user" u
	WHERE (u.created_at AT TIME ZONE 'UTC') >= ${at(from)} AND (u.created_at AT TIME ZONE 'UTC') < ${at(to)}`;

// A user pays personally or through an organization on a paid plan.
const isPaying = sql`(u."subscriptionTier" <> ${TierOptions.CONFIDENTIAL} OR EXISTS (
	SELECT 1 FROM membership m JOIN organization o ON o.id = m.organization_id
	WHERE m.user_id = u.id AND o.subscription_tier <> ${TierOptions.CONFIDENTIAL}))`;

const isActivated = sql`EXISTS (
	SELECT 1 FROM stats s WHERE s.user_id = u.id
		AND coalesce(s.total_secrets, 0) + coalesce(s.total_secret_requests, 0) > 0)`;

// --- Attribution ---

/** Signups of the window grouped by one utm field, largest first (top `limit`). */
const byField = async (
	field: 'utm_source' | 'utm_medium' | 'utm_campaign',
	window: Window,
	limit = 10
) => {
	const column = sql.raw(field);
	const rows = await db.execute<Row>(sql`
		SELECT ${column} AS label, count(*) AS value FROM (${cohort(window)}) u
		WHERE ${column} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${limit}`);
	return rows.map((row): Bar => ({ label: String(row.label), value: toNumber(row.value) }));
};

export type CampaignRow = {
	source: string;
	medium: string | null;
	campaign: string | null;
	signups: number;
	verified: number;
	activated: number;
	paying: number;
};

/** Each source/medium/campaign of the window with how far its signups got. */
const campaigns = async (window: Window): Promise<CampaignRow[]> => {
	const rows = await db.execute<Row>(sql`
		SELECT utm_source AS source, utm_medium AS medium, utm_campaign AS campaign,
			count(*) AS signups,
			count(*) FILTER (WHERE u.email_verified) AS verified,
			count(*) FILTER (WHERE ${isActivated}) AS activated,
			count(*) FILTER (WHERE ${isPaying}) AS paying
		FROM (${cohort(window)}) u
		WHERE utm_source IS NOT NULL
		GROUP BY 1, 2, 3 ORDER BY 4 DESC, 1 LIMIT 50`);
	return rows.map((row) => ({
		source: String(row.source),
		medium: row.medium ? String(row.medium) : null,
		campaign: row.campaign ? String(row.campaign) : null,
		signups: toNumber(row.signups),
		verified: toNumber(row.verified),
		activated: toNumber(row.activated),
		paying: toNumber(row.paying)
	}));
};

/** Attributed and direct signups per chart bucket. */
const attributionSeries = async (period: Period) => {
	const unit = sql.raw(`'${period.bucket}'`);
	const rows = await db.execute<Row>(sql`
		WITH buckets AS (
			SELECT generate_series(
				date_trunc(${unit}, ${at(period.from)} AT TIME ZONE ${ADMIN_TIME_ZONE}),
				date_trunc(${unit}, (${at(period.to)} - interval '1 millisecond') AT TIME ZONE ${ADMIN_TIME_ZONE}),
				${sql.raw(`'1 ${period.bucket}'::interval`)}
			) AS b
		), signups AS (
			SELECT date_trunc(${unit}, (u.created_at AT TIME ZONE 'UTC') AT TIME ZONE ${ADMIN_TIME_ZONE}) AS b,
				count(*) FILTER (WHERE utm_source IS NOT NULL) AS attributed,
				count(*) FILTER (WHERE utm_source IS NULL) AS direct
			FROM (${cohort(period)}) u GROUP BY 1
		)
		SELECT to_char(buckets.b, 'YYYY-MM-DD"T"HH24:MI') AS at,
			coalesce(attributed, 0) AS attributed, coalesce(direct, 0) AS direct
		FROM buckets LEFT JOIN signups USING (b) ORDER BY buckets.b`);
	return rows.map((row) => ({
		at: String(row.at),
		attributed: toNumber(row.attributed),
		direct: toNumber(row.direct)
	}));
};

// --- Audience ---

/** Signup email domains of the window: work domains (companies) and the freemail share. */
const emailDomains = async (window: Window) => {
	const rows = await db.execute<Row>(sql`
		SELECT lower(split_part(u.email, '@', 2)) AS domain, count(*) AS value
		FROM (${cohort(window)}) u GROUP BY 1 ORDER BY 2 DESC, 1`);
	let work = 0;
	let personal = 0;
	const workDomains: Bar[] = [];
	for (const row of rows) {
		const domain = String(row.domain);
		const value = toNumber(row.value);
		if (isWorkEmail(`x@${domain}`)) {
			work += value;
			if (workDomains.length < 10) workDomains.push({ label: domain, value });
		} else {
			personal += value;
		}
	}
	return {
		split: [
			{ label: 'Work email', value: work },
			{ label: 'Personal email', value: personal }
		],
		workDomains
	};
};

/** Marketing consent given and withdrawn in the window, and the current total. */
const consent = async ({ from, to }: Window) => {
	const [row] = await db.execute<Row>(sql`
		SELECT
			count(*) FILTER (WHERE marketing_opt_in AND (marketing_opt_in_changed_at AT TIME ZONE 'UTC') >= ${at(from)}
				AND (marketing_opt_in_changed_at AT TIME ZONE 'UTC') < ${at(to)}) AS opted_in,
			count(*) FILTER (WHERE NOT marketing_opt_in AND (marketing_opt_in_changed_at AT TIME ZONE 'UTC') >= ${at(from)}
				AND (marketing_opt_in_changed_at AT TIME ZONE 'UTC') < ${at(to)}) AS opted_out,
			count(*) FILTER (WHERE marketing_opt_in) AS subscribed,
			count(*) FILTER (WHERE marketing_prompted_at IS NOT NULL) AS asked,
			-- Opt-ins also come from elsewhere (newsletter form), so the rate counts only the asked.
			count(*) FILTER (WHERE marketing_prompted_at IS NOT NULL AND marketing_opt_in) AS accepted,
			count(*) AS users
		FROM "user"`);
	return {
		optedIn: toNumber(row?.opted_in),
		optedOut: toNumber(row?.opted_out),
		subscribed: toNumber(row?.subscribed),
		asked: toNumber(row?.asked),
		accepted: toNumber(row?.accepted),
		users: toNumber(row?.users)
	};
};

// --- Page ---

/** Everything the Marketing page shows for a period. */
export const getMarketing = async (period: Period) => {
	const [totals] = await db.execute<Row>(sql`
		SELECT count(*) AS signups, count(*) FILTER (WHERE utm_source IS NOT NULL) AS attributed
		FROM (${cohort(period)}) u`);
	const [sources, mediums, campaignNames, campaignRows, series, domains, consentNumbers] =
		await Promise.all([
			byField('utm_source', period),
			byField('utm_medium', period),
			byField('utm_campaign', period),
			campaigns(period),
			attributionSeries(period),
			emailDomains(period),
			consent(period)
		]);
	return {
		signups: toNumber(totals?.signups),
		attributed: toNumber(totals?.attributed),
		sources,
		mediums,
		campaignNames,
		campaigns: campaignRows,
		series,
		domains,
		consent: consentNumbers
	};
};
