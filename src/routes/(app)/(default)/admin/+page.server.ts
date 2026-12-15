import { periodFor } from '#lib/admin/period.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { getKpis, getLifetimeTotals, getPayingCounts } from '#lib/server/admin-stats.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);

	const period = periodFor('30d', new Date());
	const [kpis, totals, paying] = await Promise.all([
		getKpis(period, ['signups', 'active', 'secrets', 'organizations', 'subscriptions']),
		getLifetimeTotals(),
		getPayingCounts()
	]);

	return { pageTitle: m.admin_nav_overview(), kpis, totals, paying };
};
