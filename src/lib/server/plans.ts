import { Stripe } from 'stripe';

import { getActivePrices, getActiveProducts } from '$lib/server/stripe';

type PriceWithCurrencyOptions = Stripe.Price & {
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

// Stripe
export type Plan = {
	name: string;
	id: string;
	prices: { monthly: PriceWithCurrencyOptions; yearly: PriceWithCurrencyOptions };
	basePrices?: {
		monthly: PriceWithCurrencyOptions | undefined;
		yearly: PriceWithCurrencyOptions | undefined;
	};
};

/** Builds the plan list from Stripe's active products and prices (several API calls). */
export const getPlansFromStripe = async (): Promise<Plan[]> => {
	const products = await getActiveProducts();

	const plans = await Promise.all(
		products.map(async (item) => {
			const { seatPrices, basePrices } = (await getActivePrices(
				item.id,
				item.baseFeeProductId
			)) as {
				seatPrices: PriceWithCurrencyOptions[];
				basePrices: PriceWithCurrencyOptions[];
			};

			const priceByInterval = (prices: PriceWithCurrencyOptions[], interval: string) =>
				prices.find(({ recurring }) => recurring?.interval === interval);

			return {
				name: item.name,
				id: item.id,
				prices: {
					monthly: priceByInterval(seatPrices, 'month'),
					yearly: priceByInterval(seatPrices, 'year')
				},
				...(basePrices.length && {
					basePrices: {
						monthly: priceByInterval(basePrices, 'month'),
						yearly: priceByInterval(basePrices, 'year')
					}
				})
			};
		})
	);
	// Every active plan has a monthly and a yearly price in Stripe.
	return plans as Plan[];
};

/** How long a function instance reuses the plans before asking Stripe again. */
export const PLANS_CACHE_TTL_MS = 10 * 60 * 1000;

let cached: { plans: ReturnType<typeof getPlansFromStripe>; expiresAt: number } | null = null;

/**
 * The plans, cached in memory for PLANS_CACHE_TTL_MS: they change only when prices are
 * edited in Stripe, and building them takes several Stripe calls (~0.6–0.9 s).
 * Concurrent callers share one pending request; a failed request is not cached.
 */
export const getPlans = () => {
	if (cached && cached.expiresAt > Date.now()) return cached.plans;

	const plans = getPlansFromStripe();
	cached = { plans, expiresAt: Date.now() + PLANS_CACHE_TTL_MS };
	plans.catch(() => {
		if (cached?.plans === plans) cached = null;
	});
	return plans;
};

/** For tests: forget the cached plans. */
export const clearPlansCache = () => {
	cached = null;
};
