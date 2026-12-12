import { json } from '@sveltejs/kit';

import { arePlansComplete, getPlans } from '#lib/server/plans.ts';

export type { Plan } from '#lib/server/plans.ts';

export const GET = async () => {
	const plans = await getPlans();
	return json(plans, {
		headers: {
			// Plans change only when prices are edited in Stripe: let the CDN serve them
			// for 10 minutes, then refresh in the background. An incomplete list (a price
			// missing in Stripe) is cached briefly and never served stale.
			'Cache-Control': arePlansComplete(plans)
				? 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400'
				: 'public, max-age=0, s-maxage=30'
		}
	});
};
