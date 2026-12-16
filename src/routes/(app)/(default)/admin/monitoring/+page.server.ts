import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import {
	CRON_STALE_HOURS,
	getAdminActions,
	getBacklog,
	getConfiguration,
	getCronRuns,
	getDatabaseHealth,
	getEmailHealth,
	getRateLimiting,
	getWebhookHealth,
	runHealthChecks
} from '#lib/server/admin-monitoring.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);

	const [health, cronRuns, webhooks, email, rateLimiting, database, backlog, adminActions] =
		await Promise.all([
			runHealthChecks(),
			getCronRuns(),
			getWebhookHealth(),
			getEmailHealth(),
			getRateLimiting(),
			getDatabaseHealth(),
			getBacklog(),
			getAdminActions()
		]);

	return {
		pageTitle: m.admin_nav_monitoring(),
		checkedAt: new Date().toISOString(),
		cronStaleHours: CRON_STALE_HOURS,
		health,
		cronRuns,
		webhooks,
		email,
		rateLimiting,
		database,
		backlog,
		configuration: getConfiguration(),
		adminActions
	};
};
