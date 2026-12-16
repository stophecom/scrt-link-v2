import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { authenticateApiKey } from '#lib/server/api-auth.ts';
import {
	auditEventToJson,
	auditLogRetentionForTier,
	listAuditEvents,
	parseAuditFilters
} from '#lib/server/audit-log.ts';
import { db } from '#lib/server/db/index.ts';
import { membership } from '#lib/server/db/schema.ts';
import {
	AUDIT_EVENTS_MAX_LIMIT,
	auditEventsQuerySchema,
	queryParamsObject
} from '#lib/validators/apiSchemas.ts';

/**
 * An organization's audit log, for SIEM and other security tools to pull.
 * Requires an organization API key with the `audit:read` scope, created by one of its
 * owners (`Authorization: Bearer ak_…`).
 *
 * Query: `since`, `until` (ISO 8601), `category`, `action`, `q`, `actor`,
 * `site` (`main` or `white_label`), `limit` (≤ 500),
 * `cursor` (the previous response's `nextCursor`). Newest events first. Invalid values
 * get 400 (see auditEventsQuerySchema).
 */
export const GET: RequestHandler = async ({ request, url }) => {
	const result = await authenticateApiKey(request, { scope: ApiKeyScope.AUDIT_READ });
	if (!result.ok) return json(result.body, { status: result.status });
	const { auth } = result;

	if (!auth.organizationId) {
		return json({ error: 'An organization API key is required.' }, { status: 403 });
	}

	// Like the activity page, the log is for owners only: admins can create org
	// keys, so the key's creator must currently be an owner.
	const [creator] = auth.user
		? await db
				.select({ role: membership.role })
				.from(membership)
				.where(
					and(
						eq(membership.organizationId, auth.organizationId),
						eq(membership.userId, auth.user.id)
					)
				)
		: [];
	if (creator?.role !== MembershipRole.OWNER) {
		return json(
			{ error: 'Only API keys created by an organization owner can read the activity log.' },
			{ status: 403 }
		);
	}

	const retentionDays = auditLogRetentionForTier(auth.effectiveTier ?? null);
	if (!retentionDays) {
		return json(
			{ error: 'Your plan does not include API access to the activity log.' },
			{ status: 403 }
		);
	}

	const query = auditEventsQuerySchema.safeParse(queryParamsObject(url.searchParams));
	if (!query.success) {
		return json({ error: 'Invalid request', issues: z.flattenError(query.error) }, { status: 400 });
	}
	const limit = Math.min(query.data.limit ?? 100, AUDIT_EVENTS_MAX_LIMIT);

	// Without `since`, the whole retention window is returned (paged).
	const params = new URLSearchParams(url.searchParams);
	if (!params.has('since')) params.set('since', new Date(0).toISOString());
	const { filters } = parseAuditFilters(params, retentionDays);

	const { events, nextCursor } = await listAuditEvents(auth.organizationId, filters, {
		limit,
		cursor: url.searchParams.get('cursor')
	});

	return json(
		{ events: events.map(auditEventToJson), nextCursor },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
