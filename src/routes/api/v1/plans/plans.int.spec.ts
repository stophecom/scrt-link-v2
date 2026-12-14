import { beforeEach, describe, expect, test, vi } from 'vitest';

import { invoke } from '#test/integration/event.ts';

// Fake the Stripe client itself, so the real helpers in #lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	prices: { list: vi.fn(), retrieve: vi.fn() }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const price = (id: string, product: string, lookupKey: string | null, interval = 'month') => ({
	id,
	product,
	active: true,
	lookup_key: lookupKey,
	recurring: { interval, usage_type: 'licensed' },
	unit_amount: 500,
	currency_options: { usd: { unit_amount: 500 }, eur: { unit_amount: 450 } }
});

const PRICES = [
	price('price_secret_m', 'prod_secret', 'secret_monthly'),
	price('price_secret_y', 'prod_secret', 'secret_yearly', 'year'),
	price('price_top_m', 'prod_top', 'top_secret_monthly'),
	price('price_top_y', 'prod_top', 'top_secret_yearly', 'year'),
	price('price_ss_m', 'prod_ss', 'secret_service_monthly'),
	price('price_ss_y', 'prod_ss', 'secret_service_yearly', 'year'),
	price('price_tss_m', 'prod_tss', 'top_secret_service_monthly'),
	price('price_tss_y', 'prod_tss', 'top_secret_service_yearly', 'year'),
	price('price_sla_m', 'prod_sla', 'sla_monthly'),
	price('price_sla_y', 'prod_sla', 'sla_yearly', 'year'),
	// Not on sale: no lookup key (a per-seat price, a frozen amount).
	price('price_ss_seat', 'prod_ss', null)
];

const { GET } = await import('./+server');
const { clearPlansCache } = await import('#lib/server/plans.ts');

beforeEach(() => {
	clearPlansCache();
	stripe.prices.list
		.mockReset()
		.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({
			data: PRICES.filter((p) => p.lookup_key && lookup_keys.includes(p.lookup_key))
		}));
	stripe.prices.retrieve.mockReset();
});

const getPlans = async () =>
	(await invoke(GET, { url: 'http://localhost:5173/api/v1/plans' })).json();

describe('plans', () => {
	test('each plan gets the monthly and yearly price on sale, found by lookup key', async () => {
		const plans = await getPlans();

		expect(plans.map((plan: { name: string; id: string }) => [plan.name, plan.id])).toEqual([
			['Secret', 'prod_secret'],
			['Top Secret', 'prod_top'],
			['Secret Service', 'prod_ss'],
			['Top Secret Service', 'prod_tss']
		]);
		expect(plans[2]).toEqual({
			name: 'Secret Service',
			id: 'prod_ss',
			prices: {
				monthly: expect.objectContaining({
					id: 'price_ss_m',
					currency_options: expect.objectContaining({ eur: { unit_amount: 450 } })
				}),
				yearly: expect.objectContaining({ id: 'price_ss_y' })
			}
		});
	});

	test('Top Secret Service offers the SLA add-on', async () => {
		const plans = await getPlans();

		expect(plans[3].addons).toEqual({
			sla: {
				monthly: expect.objectContaining({ id: 'price_sla_m' }),
				yearly: expect.objectContaining({ id: 'price_sla_y' })
			}
		});
		expect(plans.filter((plan: { addons?: object }) => plan.addons)).toHaveLength(1);
	});

	test('a plan missing a price is left out instead of breaking the page', async () => {
		stripe.prices.list.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({
			data: PRICES.filter(
				(p) =>
					p.lookup_key && p.lookup_key !== 'top_secret_yearly' && lookup_keys.includes(p.lookup_key)
			)
		}));
		vi.spyOn(console, 'error').mockImplementation(() => {});

		const plans = await getPlans();

		expect(plans.map((plan: { name: string }) => plan.name)).not.toContain('Top Secret');
	});

	test('an incomplete list is reused only briefly, so prices created later show up', async () => {
		const withoutOrgPrices = async ({ lookup_keys }: { lookup_keys: string[] }) => ({
			data: PRICES.filter(
				(p) =>
					p.lookup_key &&
					!p.lookup_key.startsWith('secret_service') &&
					lookup_keys.includes(p.lookup_key)
			)
		});
		stripe.prices.list.mockImplementation(withoutOrgPrices);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const response = await invoke(GET);
			expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=30');
			expect((await response.json()).map((plan: { name: string }) => plan.name)).not.toContain(
				'Secret Service'
			);

			stripe.prices.list.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({
				data: PRICES.filter((p) => p.lookup_key && lookup_keys.includes(p.lookup_key))
			}));
			vi.advanceTimersByTime(31 * 1000);

			const plans = await getPlans();
			expect(plans.map((plan: { name: string }) => plan.name)).toContain('Secret Service');
		} finally {
			vi.useRealTimers();
		}
	});

	test('asks Stripe for at most 10 lookup keys per request, with currency options expanded', async () => {
		await getPlans();

		for (const [params] of stripe.prices.list.mock.calls) {
			expect(params.lookup_keys.length).toBeLessThanOrEqual(10);
			expect(params).toMatchObject({ active: true, expand: ['data.currency_options'] });
		}
		expect(stripe.prices.retrieve).not.toHaveBeenCalled();
	});

	test('the CDN may cache the plans', async () => {
		const response = await invoke(GET, { url: 'http://localhost:5173/api/v1/plans' });

		expect(response.headers.get('cache-control')).toBe(
			'public, max-age=0, s-maxage=600, stale-while-revalidate=86400'
		);
	});

	test('repeated requests reuse the plans instead of asking Stripe again', async () => {
		await invoke(GET);
		const calls = stripe.prices.list.mock.calls.length;
		await invoke(GET);

		expect(stripe.prices.list).toHaveBeenCalledTimes(calls);
	});

	test('a failed Stripe request is not cached', async () => {
		stripe.prices.list.mockRejectedValueOnce(new Error('Stripe is down'));
		await expect(invoke(GET)).rejects.toThrow('Stripe is down');

		const response = await invoke(GET);

		expect(response.status).toBe(200);
	});
});
