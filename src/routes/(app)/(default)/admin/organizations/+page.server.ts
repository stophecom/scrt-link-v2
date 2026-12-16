import { m } from '#lib/paraglide/messages.js';
import {
	parseAdminOrganizationFilters,
	requireAdmin,
	searchOrganizations
} from '#lib/server/admin.ts';
import { getTierSnapshot } from '#lib/server/admin-stats.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	const filters = parseAdminOrganizationFilters(url.searchParams);
	const [result, tiers] = await Promise.all([searchOrganizations(filters), getTierSnapshot()]);

	return {
		pageTitle: m.admin_nav_organizations(),
		filters: { ...filters, tier: filters.tier ?? '' },
		tiers: tiers.organizations,
		...result
	};
};
