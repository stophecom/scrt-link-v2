import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

import { getUserPlanLimits } from '$lib/data/plans';
import {
	auditEventToJson,
	auditLogRetentionForTier,
	listAuditEvents,
	parseAuditFilters
} from '$lib/server/audit-log';
import { db } from '$lib/server/db';
import { apiKey, organization } from '$lib/server/db/schema';

const MAX_LIMIT = 500;

/**
 * An organization's audit log, for SIEM and other security tools to pull.
 * Requires an organization API key (`Authorization: Bearer ak_…`).
 *
 * Query: `since`, `until` (ISO 8601), `category`, `action`, `q`, `limit` (≤ 500),
 * `cursor` (the previous response's `nextCursor`). Newest events first.
 */
export const GET: RequestHandler = async ({ request, url }) => {
	const authorization = request.headers.get('authorization');
	if (!authorization?.startsWith('Bearer ')) {
		return json({ error: 'No API bearer token provided.' }, { status: 401 });
	}

	const token = authorization.slice('Bearer '.length);
	const [row] = await db
		.select({ organizationId: apiKey.organizationId, tier: organization.subscriptionTier })
		.from(apiKey)
		.innerJoin(organization, eq(organization.id, apiKey.organizationId))
		.where(and(eq(apiKey.key, token), eq(apiKey.revoked, false)));

	// Personal keys have no organization, so the inner join drops them too.
	if (!row?.organizationId) {
		return json({ error: 'An organization API key is required.' }, { status: 403 });
	}

	const retentionDays = auditLogRetentionForTier(row.tier);
	if (!retentionDays || !getUserPlanLimits(row.tier).apiAccess) {
		return json(
			{ error: 'Your plan does not include API access to the activity log.' },
			{ status: 403 }
		);
	}

	const requestedLimit = Number(url.searchParams.get('limit')) || 100;
	const limit = Math.min(Math.max(Math.floor(requestedLimit), 1), MAX_LIMIT);

	// Without `since`, the whole retention window is returned (paged).
	const params = new URLSearchParams(url.searchParams);
	if (!params.has('since')) params.set('since', new Date(0).toISOString());
	const { filters } = parseAuditFilters(params, retentionDays);

	const { events, nextCursor } = await listAuditEvents(row.organizationId, filters, {
		limit,
		cursor: url.searchParams.get('cursor')
	});

	return json(
		{ events: events.map(auditEventToJson), nextCursor },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
