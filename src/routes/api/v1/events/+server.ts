import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

import { MembershipRole } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import {
	auditEventToJson,
	auditLogRetentionForTier,
	listAuditEvents,
	parseAuditFilters
} from '#lib/server/audit-log.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, membership, organization } from '#lib/server/db/schema.ts';
import { isMfaRequiredButMissing } from '#lib/server/mfa.ts';

const MAX_LIMIT = 500;

/**
 * An organization's audit log, for SIEM and other security tools to pull.
 * Requires an organization API key created by one of its owners
 * (`Authorization: Bearer ak_…`).
 *
 * Query: `since`, `until` (ISO 8601), `category`, `action`, `q`, `actor`,
 * `site` (`main` or `white_label`), `limit` (≤ 500),
 * `cursor` (the previous response's `nextCursor`). Newest events first.
 */
export const GET: RequestHandler = async ({ request, url }) => {
	const authorization = request.headers.get('authorization');
	if (!authorization?.startsWith('Bearer ')) {
		return json({ error: 'No API bearer token provided.' }, { status: 401 });
	}

	const token = authorization.slice('Bearer '.length);
	const [row] = await db
		.select({
			organizationId: apiKey.organizationId,
			creatorId: apiKey.userId,
			tier: organization.subscriptionTier,
			creatorRole: membership.role
		})
		.from(apiKey)
		.innerJoin(organization, eq(organization.id, apiKey.organizationId))
		.leftJoin(
			membership,
			and(
				eq(membership.organizationId, apiKey.organizationId),
				eq(membership.userId, apiKey.userId)
			)
		)
		.where(and(eq(apiKey.key, token), eq(apiKey.revoked, false)));

	// Personal keys have no organization, so the inner join drops them too.
	if (!row?.organizationId) {
		return json({ error: 'An organization API key is required.' }, { status: 403 });
	}

	// See api/v1/secrets: keys of members who must, but don't, use two-factor authentication.
	if (row.creatorId && (await isMfaRequiredButMissing(row.creatorId))) {
		return json(
			{ error: 'The owner of this API key must turn on two-factor authentication.' },
			{ status: 403 }
		);
	}

	// Like the activity page, the log is for owners only: admins can create org
	// keys, so the key's creator must currently be an owner.
	if (row.creatorRole !== MembershipRole.OWNER) {
		return json(
			{ error: 'Only API keys created by an organization owner can read the activity log.' },
			{ status: 403 }
		);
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
