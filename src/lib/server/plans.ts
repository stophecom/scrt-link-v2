import { Stripe } from 'stripe';

import { TierOptions } from '#lib/data/enums.ts';
import stripeInstance from '#lib/server/stripe.ts';

export type PlanPrice = Stripe.Price & {
	product: string;
	currency_options: Record<
		string,
		{
			custom_unit_amount: number | null;
			tax_behavior: Stripe.Price.TaxBehavior | null;
			unit_amount: number | null;
			unit_amount_decimal: number | null;
		}
	>;
};

export type BillingInterval = 'month' | 'year';
export type PlanPrices = { monthly: PlanPrice; yearly: PlanPrice };

export type Plan = {
	name: TierOptions;
	id: string;
	prices: PlanPrices;
	/** Optional extras sold with this plan, as items on the same subscription. */
	addons?: { sla: PlanPrices };
};

/**
 * Lookup-key stems of the prices on sale: each plan has `<stem>_monthly` and
 * `<stem>_yearly`. Prices are found by lookup key, so other prices on the same
 * products (frozen amounts of migrated subscriptions, retired prices) never
 * appear on the pricing page or pass checkout. `bin/flat-pricing.js setup`
 * creates the org plan and SLA prices.
 */
export const PLAN_LOOKUP_KEYS = {
	[TierOptions.SECRET]: 'secret',
	[TierOptions.TOP_SECRET]: 'top_secret',
	[TierOptions.SECRET_SERVICE]: 'secret_service',
	[TierOptions.TOP_SECRET_SERVICE]: 'top_secret_service'
} as const;

/** The SLA add-on, sold only with Top Secret Service. */
export const SLA_LOOKUP_KEY = 'sla';
export const SLA_PLAN = TierOptions.TOP_SECRET_SERVICE;

export type PlanTier = keyof typeof PLAN_LOOKUP_KEYS;

export const PERSONAL_PLANS: PlanTier[] = [TierOptions.SECRET, TierOptions.TOP_SECRET];
export const ORG_PLANS: PlanTier[] = [TierOptions.SECRET_SERVICE, TierOptions.TOP_SECRET_SERVICE];

const INTERVAL_SUFFIX = { month: 'monthly', year: 'yearly' } as const;

export const lookupKey = (stem: string, interval: BillingInterval) =>
	`${stem}_${INTERVAL_SUFFIX[interval]}`;

/** Which plan (or the SLA) and interval a price is sold as, from its lookup key. */
export const describePrice = (
	price: Pick<Stripe.Price, 'lookup_key'>
): { tier: PlanTier | 'sla'; interval: BillingInterval } | null => {
	const stems = [
		...(Object.entries(PLAN_LOOKUP_KEYS) as [PlanTier, string][]),
		['sla', SLA_LOOKUP_KEY] as const
	];
	for (const [tier, stem] of stems) {
		for (const interval of ['month', 'year'] as const) {
			if (price.lookup_key === lookupKey(stem, interval)) return { tier, interval };
		}
	}
	return null;
};

/** Stripe's limit of lookup keys in one prices.list call. */
const LOOKUP_KEYS_PER_REQUEST = 10;

/** Builds the plan list from the prices on sale (one or two Stripe calls). */
export const getPlansFromStripe = async (): Promise<Plan[]> => {
	const stems = [...Object.values(PLAN_LOOKUP_KEYS), SLA_LOOKUP_KEY];
	const keys = stems.flatMap((stem) => [lookupKey(stem, 'month'), lookupKey(stem, 'year')]);

	const chunks: string[][] = [];
	for (let i = 0; i < keys.length; i += LOOKUP_KEYS_PER_REQUEST) {
		chunks.push(keys.slice(i, i + LOOKUP_KEYS_PER_REQUEST));
	}
	const lists = await Promise.all(
		chunks.map((lookup_keys) =>
			stripeInstance.prices.list({
				lookup_keys,
				active: true,
				limit: 100,
				// `currency_options` is only returned when expanded.
				expand: ['data.currency_options']
			})
		)
	);
	const byKey = new Map(
		lists.flatMap((list) => list.data).map((price) => [price.lookup_key, price as PlanPrice])
	);

	const pricesFor = (stem: string): PlanPrices | null => {
		const monthly = byKey.get(lookupKey(stem, 'month'));
		const yearly = byKey.get(lookupKey(stem, 'year'));
		if (!monthly || !yearly) {
			console.error(`[plans] Missing an active price with lookup key ${stem}_monthly/_yearly`);
			return null;
		}
		return { monthly, yearly };
	};

	const sla = pricesFor(SLA_LOOKUP_KEY);

	return (Object.entries(PLAN_LOOKUP_KEYS) as [PlanTier, string][]).flatMap(([tier, stem]) => {
		const prices = pricesFor(stem);
		if (!prices) return [];
		return [
			{
				name: tier,
				id: prices.monthly.product,
				prices,
				...(tier === SLA_PLAN && sla ? { addons: { sla } } : {})
			}
		];
	});
};

/** How long a function instance reuses the plans before asking Stripe again. */
export const PLANS_CACHE_TTL_MS = 10 * 60 * 1000;

/** How long an incomplete plan list (a price missing in Stripe) is reused: short, so
 *  prices created after a deploy (bin/flat-pricing.js setup) show up within seconds. */
export const INCOMPLETE_PLANS_CACHE_TTL_MS = 30 * 1000;

/** Whether every plan, and the SLA add-on, has its prices in Stripe. */
export const arePlansComplete = (plans: Plan[]) =>
	plans.length === Object.keys(PLAN_LOOKUP_KEYS).length &&
	plans.every((plan) => plan.name !== SLA_PLAN || plan.addons?.sla);

let cached: { plans: ReturnType<typeof getPlansFromStripe>; expiresAt: number } | null = null;

/**
 * The plans, cached in memory for PLANS_CACHE_TTL_MS: they change only when prices are
 * edited in Stripe. Concurrent callers share one pending request; a failed request is
 * not cached, and an incomplete one only for INCOMPLETE_PLANS_CACHE_TTL_MS.
 */
export const getPlans = () => {
	if (cached && cached.expiresAt > Date.now()) return cached.plans;

	const plans = getPlansFromStripe();
	cached = { plans, expiresAt: Date.now() + PLANS_CACHE_TTL_MS };
	plans.then(
		(list) => {
			if (cached?.plans === plans && !arePlansComplete(list)) {
				cached.expiresAt = Date.now() + INCOMPLETE_PLANS_CACHE_TTL_MS;
			}
		},
		() => {
			if (cached?.plans === plans) cached = null;
		}
	);
	return plans;
};

/** For tests: forget the cached plans. */
export const clearPlansCache = () => {
	cached = null;
};
