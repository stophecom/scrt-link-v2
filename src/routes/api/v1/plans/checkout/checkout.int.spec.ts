import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '$lib/data/enums';
import { invoke, orHttpError } from '$test/integration/event';
import {
	createOrganization,
	createUser,
	sessionUser,
	type User
} from '$test/integration/factories';

const stripe = vi.hoisted(() => ({
	subscriptions: {
		retrieve: vi.fn(),
		update: vi.fn(),
		list: vi.fn()
	},
	prices: { retrieve: vi.fn() },
	products: { list: vi.fn() },
	customers: { create: vi.fn() },
	checkout: { sessions: { create: vi.fn() } }
}));
vi.mock('$lib/server/stripe', () => ({ default: stripe }));

const { POST, PUT } = await import('./+server');

const VICTIM_SUBSCRIPTION = {
	id: 'sub_victim',
	customer: 'cus_victim',
	items: { data: [{ id: 'si_seat', price: { lookup_key: 'top_secret_monthly' } }] }
};

const changePlan = (user: User, body: object) =>
	orHttpError(invoke(PUT, { method: 'PUT', json: body, locals: { user: sessionUser(user) } }));

// The Stripe catalog: personal plans, and org plans with a base-fee companion.
const product = (id: string, name: string) => ({ id, name, active: true });
const PRODUCTS = [
	product('prod_secret', 'Secret'),
	product('prod_top', 'Top Secret'),
	product('prod_ss', 'Secret Service'),
	product('prod_ss_base', 'Secret Service — Base fee'),
	product('prod_tss', 'Top Secret Service'),
	product('prod_tss_base', 'Top Secret Service — Base fee')
];
const price = (id: string, productId: string, overrides: object = {}) => ({
	id,
	active: true,
	lookup_key: productId.endsWith('_base') ? `${productId}_base_monthly` : `${productId}_monthly`,
	recurring: { usage_type: 'licensed', interval: 'month' },
	product: PRODUCTS.find((p) => p.id === productId),
	...overrides
});
const PRICES = Object.fromEntries(
	[
		price('price_secret', 'prod_secret'),
		price('price_secret_retired', 'prod_secret', { active: false }),
		price('price_ss', 'prod_ss'),
		price('price_ss_base', 'prod_ss_base'),
		price('price_tss', 'prod_tss'),
		price('price_tss_base', 'prod_tss_base'),
		price('price_secret_service_metered', 'prod_ss', {
			recurring: { usage_type: 'metered', interval: 'month' }
		})
	].map((p) => [p.id, p])
);

beforeEach(() => {
	stripe.subscriptions.retrieve.mockReset().mockResolvedValue(VICTIM_SUBSCRIPTION);
	stripe.subscriptions.update.mockReset().mockResolvedValue({});
	stripe.subscriptions.list.mockReset().mockResolvedValue({ data: [] });
	stripe.prices.retrieve.mockReset().mockImplementation(async (id: string) => {
		if (!PRICES[id]) throw new Error(`No such price: '${id}'`);
		return PRICES[id];
	});
	stripe.products.list.mockReset().mockResolvedValue({ data: PRODUCTS });
	stripe.customers.create.mockReset().mockResolvedValue({ id: 'cus_new' });
	stripe.checkout.sessions.create
		.mockReset()
		.mockResolvedValue({ id: 'cs_test', url: 'https://x' });
});

describe('PUT /api/v1/plans/checkout (change plan)', () => {
	test("an org owner can't change a subscription that isn't the org's, even before the org has a Stripe customer", async () => {
		const attacker = await createUser();
		const org = await createOrganization([{ userId: attacker.id, role: MembershipRole.OWNER }]); // no stripeCustomerId yet

		const response = await changePlan(attacker, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(isHttpError(response) && response.status).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("an org owner can't change another customer's subscription", async () => {
		const attacker = await createUser();
		const org = await createOrganization([{ userId: attacker.id, role: MembershipRole.OWNER }], {
			stripeCustomerId: 'cus_attacker_org'
		});

		const response = await changePlan(attacker, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(isHttpError(response) && response.status).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("an org admin (not owner) can't change the org's plan", async () => {
		const admin = await createUser();
		const org = await createOrganization([{ userId: admin.id, role: MembershipRole.ADMIN }], {
			stripeCustomerId: 'cus_victim'
		});

		const response = await changePlan(admin, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(isHttpError(response) && response.status).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test('a user without a Stripe customer is refused, not a 500', async () => {
		const user = await createUser();

		const response = await changePlan(user, {
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(isHttpError(response) && response.status).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("a user can't change another customer's subscription", async () => {
		const user = await createUser({ stripeCustomerId: 'cus_someone_else' });

		const response = await changePlan(user, {
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(isHttpError(response) && response.status).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test('the owner of the subscription can change it', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			stripeCustomerId: 'cus_victim'
		});

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss',
			basePriceId: 'price_tss_base'
		});

		expect(response).toBeInstanceOf(Response);
		expect(stripe.subscriptions.update).toHaveBeenCalledWith(
			VICTIM_SUBSCRIPTION.id,
			expect.objectContaining({ items: [{ id: 'si_seat', price: 'price_tss' }] })
		);
	});
});

const checkout = (user: User, body: object) =>
	orHttpError(invoke(POST, { json: body, locals: { user: sessionUser(user) } }));

const statusOf = (response: unknown) => (isHttpError(response) ? response.status : 200);

const sessionParams = () => stripe.checkout.sessions.create.mock.calls[0]?.[0];

describe('POST /api/v1/plans/checkout: prices are allow-listed per context', () => {
	test('a personal checkout for a personal plan starts a trial', async () => {
		const buyer = await createUser();

		const response = await checkout(buyer, { priceId: 'price_secret', currency: 'usd' });

		expect(statusOf(response)).toBe(200);
		expect(sessionParams()).toMatchObject({
			line_items: [{ price: 'price_secret', quantity: 1 }],
			subscription_data: { trial_period_days: expect.any(Number) }
		});
	});

	test.each([
		['an org plan price', 'price_ss'],
		['a base fee on its own', 'price_ss_base'],
		['a retired price', 'price_secret_retired'],
		['a metered price', 'price_secret_service_metered'],
		['an unknown price', 'price_made_up']
	])('a personal checkout rejects %s', async (_, priceId) => {
		const buyer = await createUser();

		const response = await checkout(buyer, { priceId, currency: 'usd' });

		expect(statusOf(response)).toBe(400);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});

	const orgOwner = async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);
		return { owner, org };
	};

	test("an org checkout charges the plan's base fee with the seats", async () => {
		const { owner, org } = await orgOwner();

		const response = await checkout(owner, {
			orgId: org.id,
			priceId: 'price_ss',
			basePriceId: 'price_ss_base',
			currency: 'usd'
		});

		expect(statusOf(response)).toBe(200);
		expect(sessionParams().line_items).toEqual([
			{ price: 'price_ss_base', quantity: 1 },
			{ price: 'price_ss', quantity: 1 }
		]);
	});

	test.each([
		['without the base fee', { priceId: 'price_ss' }],
		["with another plan's base fee", { priceId: 'price_tss', basePriceId: 'price_ss_base' }],
		['for a personal plan', { priceId: 'price_secret' }]
	])('an org checkout is rejected %s', async (_, prices) => {
		const { owner, org } = await orgOwner();

		const response = await checkout(owner, { orgId: org.id, currency: 'usd', ...prices });

		expect(statusOf(response)).toBe(400);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});
});

describe('POST /api/v1/plans/checkout: existing customers', () => {
	test('a customer who already subscribed before gets no second trial', async () => {
		const buyer = await createUser({ stripeCustomerId: 'cus_returning' });
		stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_old', status: 'canceled' }] });

		const response = await checkout(buyer, { priceId: 'price_secret', currency: 'usd' });

		expect(statusOf(response)).toBe(200);
		expect(sessionParams().subscription_data?.trial_period_days).toBeUndefined();
	});

	test('a customer with an active subscription must change plan instead of buying another', async () => {
		const buyer = await createUser({ stripeCustomerId: 'cus_active' });
		stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_live', status: 'active' }] });

		const response = await checkout(buyer, { priceId: 'price_secret', currency: 'usd' });

		expect(statusOf(response)).toBe(409);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});
	test('a customer with an unpaid subscription is told to fix the payment', async () => {
		const buyer = await createUser({ stripeCustomerId: 'cus_past_due' });
		stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_due', status: 'past_due' }] });

		const response = await checkout(buyer, { priceId: 'price_secret', currency: 'usd' });

		expect(statusOf(response)).toBe(409);
		expect(isHttpError(response) && response.body.message).toMatch(/payment method/);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});
});

describe('PUT /api/v1/plans/checkout: prices are allow-listed per context', () => {
	test('a personal plan change rejects an org plan price', async () => {
		const owner = await createUser({ stripeCustomerId: 'cus_victim' });

		const response = await changePlan(owner, {
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_ss'
		});

		expect(statusOf(response)).toBe(400);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});
});
