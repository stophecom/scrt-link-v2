import { DEFAULT_RANGE, isRange, periodFor, type RangeKey } from '#lib/admin/period.ts';
import { UsageMetric } from '#lib/data/usage.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import {
	getAdoption,
	getFirstActivity,
	getKpis,
	getLifetimeTotals,
	getSeries,
	getSignupFunnel,
	getTierSnapshot,
	getUsageBreakdown
} from '#lib/server/admin-stats.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	const raw = url.searchParams.get('range');
	const range: RangeKey = isRange(raw) ? raw : DEFAULT_RANGE;
	const period = periodFor(range, new Date(), range === 'all' ? await getFirstActivity() : null);

	const [kpis, series, secretTypes, channels, signupMethods, funnel, tiers, adoption, lifetime] =
		await Promise.all([
			getKpis(period),
			getSeries(period),
			getUsageBreakdown(UsageMetric.SECRET_CREATED, period),
			getUsageBreakdown(UsageMetric.SECRET_CREATED_VIA, period),
			getUsageBreakdown(UsageMetric.USER_SIGNED_UP, period),
			getSignupFunnel(period),
			getTierSnapshot(),
			getAdoption(),
			getLifetimeTotals()
		]);

	return {
		pageTitle: m.admin_nav_stats(),
		range,
		bucket: period.bucket,
		from: period.from.toISOString(),
		to: period.to.toISOString(),
		kpis,
		series,
		secretTypes,
		channels,
		signupMethods,
		funnel,
		tiers,
		adoption,
		lifetime
	};
};
