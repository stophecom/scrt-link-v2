import { json } from '@sveltejs/kit';

import { getPlans } from '$lib/server/plans';

export type { Plan } from '$lib/server/plans';

export const GET = async () =>
	json(await getPlans(), {
		headers: {
			// Plans change only when prices are edited in Stripe: let the CDN serve them
			// for 10 minutes, then refresh in the background.
			'Cache-Control': 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400'
		}
	});
