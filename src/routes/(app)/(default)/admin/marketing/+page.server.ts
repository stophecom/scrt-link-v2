import { DEFAULT_RANGE, isRange, periodFor, type RangeKey } from '#lib/admin/period.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { getMarketing } from '#lib/server/admin-marketing.ts';
import { getFirstActivity } from '#lib/server/admin-stats.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	const raw = url.searchParams.get('range');
	const range: RangeKey = isRange(raw) ? raw : DEFAULT_RANGE;
	const period = periodFor(range, new Date(), range === 'all' ? await getFirstActivity() : null);

	return {
		pageTitle: m.admin_nav_marketing(),
		range,
		bucket: period.bucket,
		from: period.from.toISOString(),
		to: period.to.toISOString(),
		...(await getMarketing(period))
	};
};
