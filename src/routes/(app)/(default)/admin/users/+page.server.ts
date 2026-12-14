import { m } from '#lib/paraglide/messages.js';
import { parseAdminUserFilters, requireAdmin, searchUsers } from '#lib/server/admin.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	const filters = parseAdminUserFilters(url.searchParams);
	const result = await searchUsers(filters);

	return {
		pageTitle: m.admin_nav_users(),
		filters: { query: filters.query, role: filters.role ?? '' },
		...result
	};
};
