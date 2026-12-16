import {
	and,
	desc,
	eq,
	gte,
	ilike,
	isNotNull,
	isNull,
	like,
	lte,
	or,
	type SQL,
	sql
} from 'drizzle-orm';

import {
	AuditAction,
	auditActions,
	type AuditCategory,
	auditPeriods,
	isAuditCategory
} from '#lib/data/audit.ts';
import { MembershipRole, type TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { DAY } from '#lib/data/units.ts';

import { db } from './db';
import { auditEvent, membership, organization, user } from './db/schema';

// ── Access ─────────────────────────────────────────────

/** Days of history an org's plan shows; 0 means the plan has no audit log. */
export const auditLogRetentionForTier = (tier: TierOptions | null | undefined) =>
	getUserPlanLimits(tier).auditLogRetentionDays;

// ── Filters ────────────────────────────────────────────

export type AuditFilters = {
	from: Date;
	to?: Date;
	category?: AuditCategory;
	action?: AuditAction;
	/** Case-insensitive substring of the actor's email or the target label. */
	search?: string;
	/** An actor's email, or a kind of actor without one (see auditActorKinds). */
	actor?: string;
	/** Where it happened: the main site or the org's white-label site. */
	site?: AuditSite;
};

/**
 * Site filter values. An org has at most one white-label site, so the log splits
 * in two: `main` (the scrt.link app, the API and scheduled jobs) and `white_label`.
 */
export const auditSites = ['main', 'white_label'] as const;
export type AuditSite = (typeof auditSites)[number];
const isAuditSite = (value: unknown): value is AuditSite =>
	(auditSites as readonly unknown[]).includes(value);

/** Actor filter values for actors without an email. */
export const auditActorKinds = ['anonymous', 'api_key', 'system'] as const;
const isActorKind = (value: string): value is (typeof auditActorKinds)[number] =>
	(auditActorKinds as readonly string[]).includes(value);

const DEFAULT_PERIOD_DAYS = 30;

const isAuditAction = (value: unknown): value is AuditAction =>
	auditActions.includes(value as AuditAction);

const parseDate = (value: string | null) => {
	if (!value) return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date;
};

/**
 * Reads filters from query params (`period` in days, or `since`/`until` as ISO
 * timestamps, plus `category`, `action`, `q`, `actor`, `site`), clamped to the retention window.
 */
export const parseAuditFilters = (params: URLSearchParams, retentionDays: number) => {
	const earliest = new Date(Date.now() - retentionDays * DAY);

	const requestedPeriod = Number(params.get('period'));
	const period = (auditPeriods as readonly number[]).includes(requestedPeriod)
		? Math.min(requestedPeriod, retentionDays)
		: Math.min(DEFAULT_PERIOD_DAYS, retentionDays);

	const since = parseDate(params.get('since'));
	const from = since
		? new Date(Math.max(since.getTime(), earliest.getTime()))
		: new Date(Date.now() - period * DAY);

	const category = params.get('category');
	const action = params.get('action');
	const search = params.get('q')?.trim().slice(0, 100);
	const actor = params.get('actor')?.trim().slice(0, 320);
	const site = params.get('site');

	const filters: AuditFilters = {
		from,
		to: parseDate(params.get('until')),
		category: isAuditCategory(category) ? category : undefined,
		action: isAuditAction(action) ? action : undefined,
		search: search || undefined,
		actor: actor || undefined,
		site: isAuditSite(site) ? site : undefined
	};

	return { filters, period };
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

const filterConditions = (organizationId: string, filters: AuditFilters) => {
	const conditions: SQL[] = [
		eq(auditEvent.organizationId, organizationId),
		gte(auditEvent.occurredAt, filters.from)
	];
	if (filters.to) conditions.push(lte(auditEvent.occurredAt, filters.to));
	if (filters.action) conditions.push(eq(auditEvent.action, filters.action));
	else if (filters.category) conditions.push(like(auditEvent.action, `${filters.category}.%`));
	if (filters.actor) {
		conditions.push(
			isActorKind(filters.actor)
				? eq(auditEvent.actorType, filters.actor)
				: eq(auditEvent.actorEmail, filters.actor)
		);
	}
	if (filters.site) {
		conditions.push(
			filters.site === 'white_label'
				? isNotNull(auditEvent.whiteLabelSiteId)
				: isNull(auditEvent.whiteLabelSiteId)
		);
	}
	if (filters.search) {
		const pattern = `%${escapeLike(filters.search)}%`;
		const match = or(ilike(auditEvent.actorEmail, pattern), ilike(auditEvent.targetLabel, pattern));
		if (match) conditions.push(match);
	}
	return conditions;
};

// ── Listing ────────────────────────────────────────────

const eventColumns = {
	id: auditEvent.id,
	occurredAt: auditEvent.occurredAt,
	action: auditEvent.action,
	actorType: auditEvent.actorType,
	actorEmail: auditEvent.actorEmail,
	apiKeyId: auditEvent.apiKeyId,
	targetType: auditEvent.targetType,
	targetId: auditEvent.targetId,
	targetLabel: auditEvent.targetLabel,
	whiteLabelSiteId: auditEvent.whiteLabelSiteId,
	country: auditEvent.country,
	client: auditEvent.client,
	ipAddress: auditEvent.ipAddress,
	userAgent: auditEvent.userAgent,
	metadata: auditEvent.metadata
};

export type AuditLogEntry = {
	id: string;
	occurredAt: Date;
	action: string;
	actorType: string;
	actorEmail: string | null;
	apiKeyId: string | null;
	targetType: string | null;
	targetId: string | null;
	targetLabel: string | null;
	whiteLabelSiteId: string | null;
	country: string | null;
	client: string | null;
	ipAddress: string | null;
	userAgent: string | null;
	metadata: Record<string, unknown> | null;
};

// Keyset cursor over (occurred_at, id), newest first: stable while events are added.
// The timestamp travels as Postgres text with microseconds: a JS Date keeps only
// milliseconds, and events within one millisecond would be skipped.
const cursorTimestamp = sql<string>`to_char(${auditEvent.occurredAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const CURSOR_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const encodeCursor = (timestamp: string, id: string) =>
	Buffer.from(`${timestamp}|${id}`).toString('base64url');

const decodeCursor = (cursor: string | null | undefined) => {
	if (!cursor) return null;
	const [timestamp, id] = Buffer.from(cursor, 'base64url').toString().split('|');
	if (!timestamp || !CURSOR_TIMESTAMP.test(timestamp)) return null;
	if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
	return { timestamp, id };
};

/** Whether `cursor` is a `nextCursor` this module issued (well-formed, not necessarily current). */
export const isAuditCursor = (cursor: string) => decodeCursor(cursor) !== null;

export const listAuditEvents = async (
	organizationId: string,
	filters: AuditFilters,
	{ limit = 50, cursor }: { limit?: number; cursor?: string | null } = {}
) => {
	const conditions = filterConditions(organizationId, filters);
	const after = decodeCursor(cursor);
	if (after) {
		const at = sql`${after.timestamp}::timestamptz`;
		conditions.push(
			sql`(${auditEvent.occurredAt} < ${at} OR (${auditEvent.occurredAt} = ${at} AND ${auditEvent.id} < ${after.id}))`
		);
	}

	const rows = await db
		.select({ ...eventColumns, cursorTimestamp })
		.from(auditEvent)
		.where(and(...conditions))
		.orderBy(desc(auditEvent.occurredAt), desc(auditEvent.id))
		.limit(limit + 1);

	const page = rows.slice(0, limit);
	const last = page[page.length - 1];
	const nextCursor = rows.length > limit ? encodeCursor(last.cursorTimestamp, last.id) : null;
	const events: AuditLogEntry[] = page.map((row) => {
		const entry: AuditLogEntry & { cursorTimestamp?: string } = { ...row };
		delete entry.cursorTimestamp;
		return entry;
	});
	return { events, nextCursor };
};

/** Every matching event, newest first, in pages (for exports). */
export async function* iterateAuditEvents(organizationId: string, filters: AuditFilters) {
	let cursor: string | null = null;
	do {
		const page = await listAuditEvents(organizationId, filters, { limit: 1000, cursor });
		yield page.events;
		cursor = page.nextCursor;
	} while (cursor);
}

/**
 * Everyone who acted in the period (former members included), for the actor
 * filter: email plus current name, if the account still exists. A–Z by email.
 */
export const getAuditActors = async (organizationId: string, from: Date) => {
	const rows = await db
		.select({ email: auditEvent.actorEmail, name: sql<string | null>`max(${user.name})` })
		.from(auditEvent)
		.leftJoin(user, eq(user.id, auditEvent.actorUserId))
		.where(
			and(
				eq(auditEvent.organizationId, organizationId),
				gte(auditEvent.occurredAt, from),
				isNotNull(auditEvent.actorEmail)
			)
		)
		.groupBy(auditEvent.actorEmail)
		.orderBy(auditEvent.actorEmail);

	return rows.flatMap((row) => (row.email ? [{ email: row.email, name: row.name }] : []));
};

// ── Summary ────────────────────────────────────────────

const countOf = (action: AuditAction) =>
	sql<number>`count(*) filter (where ${auditEvent.action} = ${action})`.mapWith(Number);

export const getAuditSummary = async (organizationId: string, from: Date) => {
	const inPeriod = and(
		eq(auditEvent.organizationId, organizationId),
		gte(auditEvent.occurredAt, from)
	);

	const [totals, byMember] = await Promise.all([
		db
			.select({
				secretsCreated: countOf(AuditAction.SECRET_CREATED),
				secretsViewed: countOf(AuditAction.SECRET_VIEWED),
				secretsExpired: countOf(AuditAction.SECRET_EXPIRED),
				failedPasswords:
					sql<number>`count(*) filter (where ${auditEvent.action} in (${AuditAction.SECRET_PASSWORD_FAILED}, ${AuditAction.SECRET_LOCKED}))`.mapWith(
						Number
					),
				requestsCreated: countOf(AuditAction.SECRET_REQUEST_CREATED),
				requestsAnswered: countOf(AuditAction.SECRET_REQUEST_ANSWERED),
				activeMembers:
					sql<number>`count(distinct ${auditEvent.actorUserId}) filter (where ${auditEvent.actorType} = 'user')`.mapWith(
						Number
					)
			})
			.from(auditEvent)
			.where(inPeriod)
			.then(([row]) => row),

		db
			.select({
				userId: auditEvent.actorUserId,
				secretsCreated: countOf(AuditAction.SECRET_CREATED),
				requestsCreated: countOf(AuditAction.SECRET_REQUEST_CREATED),
				lastActiveAt: sql<Date>`max(${auditEvent.occurredAt})`.mapWith(
					(value: string) => new Date(value)
				)
			})
			.from(auditEvent)
			.where(and(inPeriod, eq(auditEvent.actorType, 'user')))
			.groupBy(auditEvent.actorUserId)
	]);

	return { totals, byMember };
};

// ── Export ─────────────────────────────────────────────

export const auditCsvColumns = [
	'occurred_at',
	'action',
	'actor_type',
	'actor_email',
	'api_key_id',
	'target_type',
	'target_id',
	'target_label',
	'country',
	'client',
	'ip_address',
	'user_agent',
	'metadata',
	'white_label_site_id'
] as const;

/**
 * One CSV field. Quotes as needed and defuses spreadsheet formulas: a value
 * starting with = + - @ (or tab/CR) gets a leading apostrophe, since actor
 * emails and target labels are user-controlled.
 */
export const csvField = (value: unknown) => {
	if (value === null || value === undefined) return '';
	let text = value instanceof Date ? value.toISOString() : String(value);
	if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const auditEventToCsvRow = (entry: AuditLogEntry) =>
	[
		entry.occurredAt,
		entry.action,
		entry.actorType,
		entry.actorEmail,
		entry.apiKeyId,
		entry.targetType,
		entry.targetId,
		entry.targetLabel,
		entry.country,
		entry.client,
		entry.ipAddress,
		entry.userAgent,
		entry.metadata ? JSON.stringify(entry.metadata) : null,
		entry.whiteLabelSiteId
	]
		.map(csvField)
		.join(',');

/** The public (export/API) shape of an event. */
export const auditEventToJson = (entry: AuditLogEntry) => ({
	id: entry.id,
	occurredAt: entry.occurredAt.toISOString(),
	action: entry.action,
	actor: {
		type: entry.actorType,
		email: entry.actorEmail,
		apiKeyId: entry.apiKeyId
	},
	target: entry.targetType
		? { type: entry.targetType, id: entry.targetId, label: entry.targetLabel }
		: null,
	// Null: the main site (app, API, scheduled jobs).
	whiteLabelSiteId: entry.whiteLabelSiteId,
	country: entry.country,
	client: entry.client,
	ipAddress: entry.ipAddress,
	userAgent: entry.userAgent,
	metadata: entry.metadata
});

const encoder = new TextEncoder();

/** Streams all matching events as CSV (with header) or JSON Lines. */
export const streamAuditExport = (
	organizationId: string,
	filters: AuditFilters,
	format: 'csv' | 'jsonl'
) =>
	new ReadableStream<Uint8Array>({
		async start(controller) {
			try {
				if (format === 'csv')
					controller.enqueue(encoder.encode(`${auditCsvColumns.join(',')}\r\n`));
				for await (const page of iterateAuditEvents(organizationId, filters)) {
					const lines = page.map((entry) =>
						format === 'csv'
							? `${auditEventToCsvRow(entry)}\r\n`
							: `${JSON.stringify(auditEventToJson(entry))}\n`
					);
					controller.enqueue(encoder.encode(lines.join('')));
				}
				controller.close();
			} catch (e) {
				console.error('[audit] Export failed:', e);
				controller.error(e);
			}
		}
	});

/**
 * The org, if the user may read and configure its audit log: owners only, since
 * the log also records what admins do. For handlers that don't run under the org
 * layout's load.
 */
export const getAuditLogAccess = async (userId: string, organizationId: string) => {
	const [row] = await db
		.select({ org: organization, role: membership.role })
		.from(membership)
		.innerJoin(organization, eq(organization.id, membership.organizationId))
		.where(and(eq(membership.userId, userId), eq(membership.organizationId, organizationId)));

	if (row?.role !== MembershipRole.OWNER) return null;
	return row;
};
