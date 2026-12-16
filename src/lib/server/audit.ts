import { and, eq, inArray, sql } from 'drizzle-orm';

import {
	type AuditAction,
	AuditAction as AuditActionValues,
	type AuditActorType
} from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits, tierLevel } from '#lib/data/plans.ts';

import { db } from './db';
import { auditEvent, membership, organization, secret, secretRequest } from './db/schema';
import { ORG_PLAN_TO_MEMBER_TIER } from './organization';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Transaction;

// ── Request context ────────────────────────────────────

/**
 * What an event records about where it came from. Everything is captured, but
 * `ipAddress` and `userAgent` are written only for organizations that opted
 * into IP logging (see recordAuditEvent).
 */
export type AuditRequestContext = {
	country: string | null;
	client: string | null;
	ipAddress: string | null;
	userAgent: string | null;
};

const emptyContext: AuditRequestContext = {
	country: null,
	client: null,
	ipAddress: null,
	userAgent: null
};

const detectBrowser = (ua: string) => {
	if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
	if (/OPR\/|Opera/.test(ua)) return 'Opera';
	if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
	if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
	if (/Safari\//.test(ua)) return 'Safari';
	return null;
};

const detectOs = (ua: string) => {
	if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
	if (/Android/.test(ua)) return 'Android';
	if (/CrOS/.test(ua)) return 'ChromeOS';
	if (/Windows/.test(ua)) return 'Windows';
	if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
	if (/Linux/.test(ua)) return 'Linux';
	return null;
};

/** A coarse, non-identifying description of a user agent, e.g. "Chrome on macOS". */
export const describeClient = (userAgent: string | null | undefined): string | null => {
	if (!userAgent) return null;
	if (/^curl\//i.test(userAgent)) return 'curl';
	if (/node|undici/i.test(userAgent)) return 'Node.js';

	const browser = detectBrowser(userAgent);
	const os = detectOs(userAgent);
	if (browser && os) return `${browser} on ${os}`;
	return browser ?? os ?? 'Other';
};

type RequestLike = { request: Request; getClientAddress?: () => string };

/**
 * Reads the request context of an event. `client` overrides the browser
 * description, e.g. 'API' for API calls.
 */
export const auditRequestContext = (
	event: RequestLike,
	{ client }: { client?: string } = {}
): AuditRequestContext => {
	const headers = event.request.headers;
	// Set by the hosting edge: Vercel, or Cloudflare in front of a Docker deployment.
	// Absent locally, so local events have no country.
	const country =
		(headers.get('x-vercel-ip-country') ?? headers.get('cf-ipcountry'))?.toUpperCase() ?? null;
	const userAgent = headers.get('user-agent');

	let ipAddress: string | null = null;
	try {
		ipAddress = event.getClientAddress?.() ?? null;
	} catch {
		// Not available outside a real server (e.g. tests, prerendering).
	}

	return {
		country: country && /^[A-Z]{2}$/.test(country) ? country : null,
		client: client ?? describeClient(userAgent),
		ipAddress,
		userAgent: userAgent ? userAgent.slice(0, 512) : null
	};
};

// ── Organization attribution ───────────────────────────

/**
 * The organization whose plan a member's activity on the main app runs under:
 * the org that grants a higher feature level than the member's own plan. If the
 * personal plan is at least as good, the activity is personal and belongs to no
 * org. Ties between orgs resolve to the lowest org id, so the choice is stable.
 */
export const getMemberAuditOrganizationId = async (
	userId: string,
	personalTier: TierOptions | null | undefined
): Promise<string | null> => {
	const rows = await db
		.select({
			organizationId: organization.id,
			subscriptionTier: organization.subscriptionTier,
			role: membership.role
		})
		.from(membership)
		.innerJoin(organization, eq(membership.organizationId, organization.id))
		.where(eq(membership.userId, userId))
		.orderBy(organization.id);

	let best: { organizationId: string; level: number } | null = null;
	const personalLevel = tierLevel(personalTier ?? TierOptions.CONFIDENTIAL);

	for (const row of rows) {
		if (!row.subscriptionTier) continue;
		const conferred =
			row.role === MembershipRole.OWNER || row.role === MembershipRole.ADMIN
				? row.subscriptionTier
				: ORG_PLAN_TO_MEMBER_TIER[row.subscriptionTier];
		if (!conferred) continue;

		const level = tierLevel(conferred);
		if (level > personalLevel && (!best || level > best.level)) {
			best = { organizationId: row.organizationId, level };
		}
	}

	return best?.organizationId ?? null;
};

type ResolveAuditOrganization = {
	userId?: string | null;
	personalTier?: TierOptions | null;
	whiteLabelSite?: { organizationId: string | null } | null;
	apiKeyOrganizationId?: string | null;
};

/**
 * The organization a secret or secret request is attributed to, decided once at
 * creation: an org API key's org, the org owning the white-label site it was
 * created on (anonymous visitors included), or the org whose plan the member
 * uses. Null means personal use: nothing is recorded.
 */
export const resolveAuditOrganizationId = async ({
	userId,
	personalTier,
	whiteLabelSite,
	apiKeyOrganizationId
}: ResolveAuditOrganization): Promise<string | null> => {
	if (apiKeyOrganizationId) return apiKeyOrganizationId;
	if (whiteLabelSite) return whiteLabelSite.organizationId ?? null;
	if (userId) return getMemberAuditOrganizationId(userId, personalTier);
	return null;
};

/** Every organization a user belongs to (sign-ins are recorded in each). */
export const getOrganizationIdsForMember = async (userId: string) =>
	(
		await db
			.select({ organizationId: membership.organizationId })
			.from(membership)
			.where(eq(membership.userId, userId))
	).map((row) => row.organizationId);

// ── Recording ──────────────────────────────────────────

export type AuditActor =
	| { type: 'user'; userId: string; email: string }
	| { type: 'api_key'; apiKeyId: string; userId?: string | null; email?: string | null }
	| { type: 'anonymous' }
	| { type: 'system' };

export type AuditEventInput = {
	/** Null only for platform admin actions (see recordAdminAuditEvent). */
	organizationId: string | null;
	action: AuditAction;
	actor: AuditActor;
	target?: { type: string; id?: string | null; label?: string | null };
	whiteLabelSiteId?: string | null;
	context?: AuditRequestContext;
	metadata?: Record<string, unknown>;
	occurredAt?: Date;
};

const actorColumns = (actor: AuditActor) => {
	const actorType: AuditActorType = actor.type;
	switch (actor.type) {
		case 'user':
			return { actorType, actorUserId: actor.userId, actorEmail: actor.email };
		case 'api_key':
			return {
				actorType,
				actorUserId: actor.userId ?? null,
				actorEmail: actor.email ?? null,
				apiKeyId: actor.apiKeyId
			};
		default:
			return { actorType };
	}
};

/**
 * Appends events to organizations' audit logs. Pass a transaction to record them
 * atomically with the change they describe; it throws like any write.
 */
export const recordAuditEvents = async (inputs: AuditEventInput[], executor: Executor = db) => {
	if (!inputs.length) return;

	// IP address and full user agent are kept only where the org opted in.
	const needsIpSetting = inputs.some((i) => i.context?.ipAddress || i.context?.userAgent);
	const ipLoggingOrgs = new Set<string>();
	if (needsIpSetting) {
		const orgIds = [
			...new Set(inputs.flatMap((i) => (i.organizationId ? [i.organizationId] : [])))
		];
		const rows = await executor
			.select({ id: organization.id })
			.from(organization)
			.where(and(inArray(organization.id, orgIds), eq(organization.auditIpLogging, true)));
		rows.forEach((row) => ipLoggingOrgs.add(row.id));
	}

	await executor.insert(auditEvent).values(
		inputs.map((input) => {
			const context = input.context ?? emptyContext;
			const withIp = !!input.organizationId && ipLoggingOrgs.has(input.organizationId);
			return {
				organizationId: input.organizationId,
				action: input.action,
				...actorColumns(input.actor),
				targetType: input.target?.type ?? null,
				targetId: input.target?.id ?? null,
				targetLabel: input.target?.label ?? null,
				whiteLabelSiteId: input.whiteLabelSiteId ?? null,
				country: context.country,
				client: context.client,
				ipAddress: withIp ? context.ipAddress : null,
				userAgent: withIp ? context.userAgent : null,
				metadata: input.metadata ?? null,
				...(input.occurredAt ? { occurredAt: input.occurredAt } : {})
			};
		})
	);
};

export const recordAuditEvent = (input: AuditEventInput, executor: Executor = db) =>
	recordAuditEvents([input], executor);

/**
 * Best effort: for events recorded after the change already happened, where a
 * logging failure must not fail the user's request. Logs no event data.
 */
export const tryRecordAuditEvents = async (inputs: AuditEventInput[]) => {
	try {
		await recordAuditEvents(inputs);
	} catch (e) {
		console.error('[audit] Failed to record events:', inputs.map((i) => i.action).join(', '), e);
	}
};

export const tryRecordAuditEvent = (input: AuditEventInput) => tryRecordAuditEvents([input]);

/**
 * Records a platform admin action (`admin.*`). It belongs to no organization, so
 * no org log shows it; it never stores IP address or user agent.
 */
export const recordAdminAuditEvent = (
	input: Omit<AuditEventInput, 'organizationId' | 'whiteLabelSiteId'>,
	executor: Executor = db
) => recordAuditEvent({ ...input, organizationId: null }, executor);

/** Erases stored IP addresses and user agents from an organization's events. */
export const eraseAuditIpData = async (organizationId: string, executor: Executor = db) =>
	executor
		.update(auditEvent)
		.set({ ipAddress: null, userAgent: null })
		.where(eq(auditEvent.organizationId, organizationId));

/** Actor and context of the signed-in user making a request, if any. */
export const signedInAudit = (event: RequestLike & { locals: App.Locals }) =>
	event.locals.user
		? {
				actor: {
					type: 'user' as const,
					userId: event.locals.user.id,
					email: event.locals.user.email
				},
				context: auditRequestContext(event)
			}
		: undefined;

// ── Scheduled jobs ─────────────────────────────────────

/**
 * Records `secret.expired` and `secret_request.expired` for org-attributed items
 * that expired unused, dated at their expiry. Idempotent: the cleanup job may
 * run any number of times before the rows themselves are deleted.
 */
export const recordExpiryEvents = async () => {
	const secrets = await db.execute(sql`
		INSERT INTO ${auditEvent} (organization_id, occurred_at, action, actor_type, target_type, target_id, white_label_site_id, metadata)
		SELECT s.organization_id, s.expires_at, ${AuditActionValues.SECRET_EXPIRED}, 'system', 'secret', s.receipt_id, s.white_label_site_id,
			jsonb_build_object('views', s.view_count, 'viewLimit', s.view_limit)
		FROM ${secret} s
		WHERE s.organization_id IS NOT NULL
			AND s.retrieved_at IS NULL
			AND s.expires_at <= now()
			AND NOT EXISTS (
				SELECT 1 FROM ${auditEvent} e
				WHERE e.target_type = 'secret' AND e.target_id = s.receipt_id
					AND e.action = ${AuditActionValues.SECRET_EXPIRED}
			)
	`);

	const requests = await db.execute(sql`
		INSERT INTO ${auditEvent} (organization_id, occurred_at, action, actor_type, target_type, target_id)
		SELECT r.organization_id, r.expires_at, ${AuditActionValues.SECRET_REQUEST_EXPIRED}, 'system', 'secret_request', r.receipt_id
		FROM ${secretRequest} r
		WHERE r.organization_id IS NOT NULL
			AND r.responded_at IS NULL
			AND r.expires_at <= now()
			AND NOT EXISTS (
				SELECT 1 FROM ${auditEvent} e
				WHERE e.target_type = 'secret_request' AND e.target_id = r.receipt_id
					AND e.action = ${AuditActionValues.SECRET_REQUEST_EXPIRED}
			)
	`);

	return { secrets: secrets.count, secretRequests: requests.count };
};

/** Retention for orgs whose plan includes no audit log (events are kept, not shown). */
export const DEFAULT_AUDIT_RETENTION_DAYS = 90;

export const auditRetentionDays = (tier: TierOptions | null | undefined) =>
	getUserPlanLimits(tier).auditLogRetentionDays || DEFAULT_AUDIT_RETENTION_DAYS;

/** Deletes events older than the retention period of their organization's plan. */
export const deleteExpiredAuditEvents = async () => {
	const retentionByTier = sql.join(
		Object.values(TierOptions).map((tier) => sql`WHEN ${tier} THEN ${auditRetentionDays(tier)}`),
		sql` `
	);

	const result = await db.execute(sql`
		DELETE FROM ${auditEvent} e
		USING ${organization} o
		WHERE o.id = e.organization_id
			AND e.occurred_at < now() - make_interval(days => (
				CASE o.subscription_tier ${retentionByTier} ELSE ${DEFAULT_AUDIT_RETENTION_DAYS} END
			)::int)
	`);

	return result.count;
};
