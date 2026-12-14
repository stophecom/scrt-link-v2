import { error } from '@sveltejs/kit';

import {
	auditLogRetentionForTier,
	getAuditLogAccess,
	parseAuditFilters,
	streamAuditExport
} from '#lib/server/audit-log.ts';

import type { RequestHandler } from './$types';

/** Downloads the org's audit log, with the page's filters, as CSV or JSON Lines. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Sign in to export the activity log.');

	const access = await getAuditLogAccess(locals.user.id, params.orgId);
	if (!access) error(403, 'Only org owners can export the activity log.');

	const retentionDays = auditLogRetentionForTier(access.org.subscriptionTier);
	if (!retentionDays) error(403, 'Your plan does not include the activity log.');

	const format = url.searchParams.get('format') === 'jsonl' ? 'jsonl' : 'csv';
	const { filters } = parseAuditFilters(url.searchParams, retentionDays);

	const date = new Date().toISOString().slice(0, 10);
	const filename = `audit-log-${date}.${format}`;

	return new Response(streamAuditExport(access.org.id, filters, format), {
		headers: {
			'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store'
		}
	});
};
