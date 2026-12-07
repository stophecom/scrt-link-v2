import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '$lib/data/enums';
import { invoke, loaded } from '$test/integration/event';
import { createOrganization, createUser, sessionUser } from '$test/integration/factories';

// Fake the Stripe client itself, so the real helpers in $lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	customers: { retrieve: vi.fn() },
	products: { list: vi.fn() },
	prices: { list: vi.fn(), retrieve: vi.fn() },
	billingPortal: { sessions: { create: vi.fn() } }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const { load } = await import('./+page.server');
const { clearPlansCache } = await import('$lib/server/plans');

const PRICES = [
	{
		id: 'price_m',
		product: 'prod_secret',
		recurring: { interval: 'month', usage_type: 'licensed' }
	},
	{ id: 'price_y', product: 'prod_secret', recurring: { interval: 'year', usage_type: 'licensed' } }
];

const activeSubscription = (id: string) => ({
	id,
	status: 'active',
	items: { data: [] }
});

beforeEach(() => {
	clearPlansCache();
	stripe.products.list.mockReset().mockResolvedValue({
		data: [{ id: 'prod_secret', name: 'Secret' }]
	});
	stripe.prices.list.mockReset().mockResolvedValue({ data: PRICES });
	stripe.prices.retrieve
		.mockReset()
		.mockImplementation(async (id: string) => PRICES.find((p) => p.id === id));
	stripe.customers.retrieve.mockReset().mockImplementation(async (id: string) => ({
		id,
		subscriptions: { data: [activeSubscription(`sub_${id}`)] }
	}));
	stripe.billingPortal.sessions.create
		.mockReset()
		.mockResolvedValue({ url: 'https://billing.stripe.com/p/session_x' });

	// The page reads the (cached) plans directly, not through an HTTP round trip.
	vi.stubGlobal('fetch', async (input: string) => {
		throw new Error(`Unexpected fetch: ${input}`);
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('pricing page', () => {
	test('a visitor gets the plans and no subscription', async () => {
		const data = loaded(await invoke(load));

		expect(data.plans?.map((plan: { id: string }) => plan.id)).toEqual(['prod_secret']);
		expect(data).toMatchObject({
			subscription: null,
			stripePortalUrl: null,
			orgSubscription: null,
			orgId: null
		});
	});

	test('a subscriber gets their subscription and a way to the billing portal', async () => {
		const subscriber = await createUser({ stripeCustomerId: 'cus_me' });

		const data = loaded(await invoke(load, { locals: { user: sessionUser(subscriber) } }));

		expect(data.subscription).toMatchObject({ id: 'sub_cus_me', status: 'active' });
		expect(data.stripePortalUrl).toBe('/account/billing-portal?return=pricing');
		expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
	});

	test('an organization owner gets the organization’s subscription', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			name: 'Acme',
			stripeCustomerId: 'cus_org'
		});

		const data = loaded(await invoke(load, { locals: { user: sessionUser(owner) } }));

		expect(data).toMatchObject({
			orgId: org.id,
			orgName: 'Acme',
			orgSubscription: { id: 'sub_cus_org', status: 'active' }
		});
	});
});
