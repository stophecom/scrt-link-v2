import { beforeEach, describe, expect, test, vi } from 'vitest';

import { invoke } from '$test/integration/event';

// Fake the Stripe client itself, so the real helpers in $lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	products: { list: vi.fn() },
	prices: { list: vi.fn(), retrieve: vi.fn() }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const price = (
	id: string,
	product: string,
	interval: 'month' | 'year',
	options: { lookupKey?: string; usage?: 'licensed' | 'metered' } = {}
) => ({
	id,
	product,
	lookup_key: options.lookupKey ?? null,
	recurring: { interval, usage_type: options.usage ?? 'licensed' },
	unit_amount: 500,
	currency_options: { usd: { unit_amount: 500 }, eur: { unit_amount: 450 } }
});

const PRODUCTS = [
	{ id: 'prod_secret', name: 'Secret' },
	{ id: 'prod_ss', name: 'Secret Service' },
	{ id: 'prod_ss_base', name: 'Secret Service — Base fee' },
	{ id: 'prod_unrelated', name: 'Sticker pack' }
];

const PRICES = [
	price('price_secret_m', 'prod_secret', 'month'),
	price('price_secret_y', 'prod_secret', 'year'),
	price('price_secret_metered', 'prod_secret', 'month', { usage: 'metered' }),
	price('price_ss_m', 'prod_ss', 'month'),
	price('price_ss_y', 'prod_ss', 'year'),
	price('price_ss_base_m', 'prod_ss_base', 'month', { lookupKey: 'ss_base_monthly' }),
	price('price_ss_base_y', 'prod_ss_base', 'year', { lookupKey: 'ss_base_yearly' })
];

const { GET } = await import('./+server');
const { clearPlansCache } = await import('$lib/server/plans');

beforeEach(() => {
	clearPlansCache();
	stripe.products.list.mockReset().mockResolvedValue({ data: PRODUCTS });
	stripe.prices.list.mockReset().mockImplementation(async ({ product }: { product: string }) => ({
		data: PRICES.filter((p) => p.product === product)
	}));
	stripe.prices.retrieve
		.mockReset()
		.mockImplementation(async (id: string) => PRICES.find((p) => p.id === id));
});

describe('plans', () => {
	test('pairs each plan with its monthly and yearly seat price and base fee', async () => {
		const plans = await (await invoke(GET, { url: 'http://localhost:5173/api/v1/plans' })).json();

		expect(plans).toEqual([
			{
				name: 'Secret',
				id: 'prod_secret',
				prices: {
					monthly: expect.objectContaining({
						id: 'price_secret_m',
						currency_options: expect.objectContaining({ eur: { unit_amount: 450 } })
					}),
					yearly: expect.objectContaining({ id: 'price_secret_y' })
				},
				// Base fees are matched by name prefix ("Secret " + …), so the personal plan
				// also picks up the business base fee. Only the business plan picker reads it.
				basePrices: {
					monthly: expect.objectContaining({ id: 'price_ss_base_m' }),
					yearly: expect.objectContaining({ id: 'price_ss_base_y' })
				}
			},
			{
				name: 'Secret Service',
				id: 'prod_ss',
				prices: {
					monthly: expect.objectContaining({ id: 'price_ss_m' }),
					yearly: expect.objectContaining({ id: 'price_ss_y' })
				},
				basePrices: {
					monthly: expect.objectContaining({ id: 'price_ss_base_m' }),
					yearly: expect.objectContaining({ id: 'price_ss_base_y' })
				}
			}
		]);
	});

	test('the endpoint serves the plans as JSON', async () => {
		const response = await invoke(GET, { url: 'http://localhost:5173/api/v1/plans' });

		expect(response.status).toBe(200);
		expect((await response.json()).map((plan: { id: string }) => plan.id)).toEqual([
			'prod_secret',
			'prod_ss'
		]);
	});

	test('the CDN may cache the plans', async () => {
		const response = await invoke(GET, { url: 'http://localhost:5173/api/v1/plans' });

		expect(response.headers.get('cache-control')).toBe(
			'public, max-age=0, s-maxage=600, stale-while-revalidate=86400'
		);
	});

	test('repeated requests reuse the plans instead of asking Stripe again', async () => {
		await invoke(GET);
		await invoke(GET);

		expect(stripe.products.list).toHaveBeenCalledTimes(1);
		// currency_options come expanded on the list call: no request per price.
		expect(stripe.prices.retrieve).not.toHaveBeenCalled();
		expect(stripe.prices.list).toHaveBeenCalledWith(
			expect.objectContaining({ expand: ['data.currency_options'] })
		);
	});

	test('a failed Stripe request is not cached', async () => {
		stripe.products.list.mockRejectedValueOnce(new Error('Stripe is down'));
		await expect(invoke(GET)).rejects.toThrow('Stripe is down');

		const response = await invoke(GET);

		expect(response.status).toBe(200);
		expect(stripe.products.list).toHaveBeenCalledTimes(2);
	});
});
