import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '#lib/data/enums.ts';
import { clearPlansCache } from '#lib/server/plans.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import {
	createInvite,
	createOrganization,
	createUser,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

const stripe = vi.hoisted(() => ({
	subscriptions: {
		retrieve: vi.fn(),
		update: vi.fn(),
		list: vi.fn()
	},
	prices: { retrieve: vi.fn(), list: vi.fn() },
	customers: { create: vi.fn() },
	checkout: { sessions: { create: vi.fn() } }
}));
// Only the client is faked: the module's helpers (isSlaProduct) stay real.
vi.mock('#lib/server/stripe.ts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	default: stripe
}));

const { POST, PUT } = await import('./+server');

// The Stripe catalog: prices on sale carry a plan lookup key; older prices don't.
const PRODUCTS = {
	secret: { id: 'prod_secret', name: 'Secret', metadata: {} },
	ss: { id: 'prod_ss', name: 'Secret Service', metadata: {} },
	ssBase: { id: 'prod_ss_base', name: 'Secret Service - Base', metadata: {} },
	tss: { id: 'prod_tss', name: 'Top Secret Service', metadata: {} },
	sla: { id: 'prod_sla', name: 'Availability SLA', metadata: { addon: 'sla' } }
};
const price = (
	id: string,
	product: string,
	lookupKey: string | null,
	{ interval = 'month', active = true }: { interval?: 'month' | 'year'; active?: boolean } = {}
) => ({
	id,
	active,
	product,
	lookup_key: lookupKey,
	recurring: { usage_type: 'licensed', interval },
	unit_amount: 100,
	currency_options: { usd: { unit_amount: 100 } }
});
const PRICES = Object.fromEntries(
	[
		price('price_secret', 'prod_secret', 'secret_monthly'),
		price('price_secret_y', 'prod_secret', 'secret_yearly', { interval: 'year' }),
		price('price_secret_retired', 'prod_secret', null, { active: false }),
		price('price_ss', 'prod_ss', 'secret_service_monthly'),
		price('price_ss_y', 'prod_ss', 'secret_service_yearly', { interval: 'year' }),
		price('price_ss_seat', 'prod_ss', null),
		price('price_ss_base', 'prod_ss_base', 'secret_service_base_monthly'),
		price('price_tss', 'prod_tss', 'top_secret_service_monthly'),
		price('price_tss_y', 'prod_tss', 'top_secret_service_yearly', { interval: 'year' }),
		price('price_tss_frozen', 'prod_tss', null),
		price('price_sla', 'prod_sla', 'sla_monthly'),
		price('price_sla_y', 'prod_sla', 'sla_yearly', { interval: 'year' })
	].map((p) => [p.id, p])
);

/** A subscription item as `subscriptions.retrieve` returns it with products expanded. */
const item = (id: string, priceId: string, product: object, quantity = 1) => ({
	id,
	quantity,
	price: { ...PRICES[priceId], product }
});

const VICTIM_SUBSCRIPTION = {
	id: 'sub_victim',
	customer: 'cus_victim',
	items: { data: [item('si_plan', 'price_ss', PRODUCTS.ss)] }
};

const changePlan = (user: User, body: object) =>
	orHttpError(invoke(PUT, { method: 'PUT', json: body, locals: { user: sessionUser(user) } }));

const checkout = (user: User, body: object) =>
	orHttpError(invoke(POST, { json: body, locals: { user: sessionUser(user) } }));

const statusOf = (response: unknown) => (isHttpError(response) ? response.status : 200);

const sessionParams = () => stripe.checkout.sessions.create.mock.calls[0]?.[0];
const updatedItems = () => stripe.subscriptions.update.mock.calls[0]?.[1].items;
const prorationBehavior = () => stripe.subscriptions.update.mock.calls[0]?.[1].proration_behavior;

/** An org with `members` members (the first is the owner) and optional Stripe customer. */
const orgWith = async (members = 1, stripeCustomerId?: string) => {
	const users = await Promise.all(Array.from({ length: members }, () => createUser()));
	const org = await createOrganization(
		users.map((u, i) => ({
			userId: u.id,
			role: i === 0 ? MembershipRole.OWNER : MembershipRole.MEMBER
		})),
		stripeCustomerId ? { stripeCustomerId } : {}
	);
	return { owner: users[0], org };
};

beforeEach(() => {
	clearPlansCache();
	stripe.subscriptions.retrieve.mockReset().mockResolvedValue(VICTIM_SUBSCRIPTION);
	stripe.subscriptions.update.mockReset().mockResolvedValue({});
	stripe.subscriptions.list.mockReset().mockResolvedValue({ data: [] });
	stripe.prices.retrieve.mockReset().mockImplementation(async (id: string) => {
		if (!PRICES[id]) throw new Error(`No such price: '${id}'`);
		return PRICES[id];
	});
	stripe.prices.list
		.mockReset()
		.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({
			data: Object.values(PRICES).filter(
				(p) => p.active && p.lookup_key && lookup_keys.includes(p.lookup_key)
			)
		}));
	stripe.customers.create.mockReset().mockResolvedValue({ id: 'cus_new' });
	stripe.checkout.sessions.create
		.mockReset()
		.mockResolvedValue({ id: 'cs_test', url: 'https://x' });
});

describe('PUT /api/v1/plans/checkout (change plan)', () => {
	test("an org owner can't change a subscription that isn't the org's, even before the org has a Stripe customer", async () => {
		const { owner, org } = await orgWith(1); // no stripeCustomerId yet

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(statusOf(response)).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("an org owner can't change another customer's subscription", async () => {
		const { owner, org } = await orgWith(1, 'cus_attacker_org');

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(statusOf(response)).toBe(403);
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

		expect(statusOf(response)).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test('a user without a Stripe customer is refused, not a 500', async () => {
		const user = await createUser();

		const response = await changePlan(user, {
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(statusOf(response)).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("a user can't change another customer's subscription", async () => {
		const user = await createUser({ stripeCustomerId: 'cus_someone_else' });

		const response = await changePlan(user, {
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_cheap'
		});

		expect(statusOf(response)).toBe(403);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test('the owner of the subscription can change it to one flat plan item', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss'
		});

		expect(statusOf(response)).toBe(200);
		expect(updatedItems()).toEqual([{ id: 'si_plan', price: 'price_tss', quantity: 1 }]);
	});

	test('a per-seat subscription loses its base fee and seat quantity on a plan change', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: {
				data: [
					item('si_base', 'price_ss_base', PRODUCTS.ssBase),
					item('si_seat', 'price_ss_seat', PRODUCTS.ss, 3)
				]
			}
		});

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss'
		});

		expect(updatedItems()).toEqual([
			{ id: 'si_seat', price: 'price_tss', quantity: 1 },
			{ id: 'si_base', deleted: true }
		]);
	});

	test('a plan change on the same interval bills the difference at the next renewal', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss'
		});

		expect(prorationBehavior()).toBe('create_prorations');
	});

	// Flexible billing mode (the default for subscriptions created since API version
	// 2025-09-30.clover) starts the new period at once but leaves the proration
	// pending until the next renewal: on a yearly plan, a year of unpaid service.
	test.each([
		['monthly to yearly', 'price_ss', 'price_tss_y'],
		['yearly to monthly', 'price_ss_y', 'price_tss']
	])('a plan change from %s is invoiced right away', async (_, fromPrice, toPrice) => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: { data: [item('si_plan', fromPrice, PRODUCTS.ss)] }
		});

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: toPrice
		});

		expect(prorationBehavior()).toBe('always_invoice');
	});

	test('the SLA comes with the interval of the new plan', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss_y',
			sla: true
		});

		expect(updatedItems()).toEqual([
			{ id: 'si_plan', price: 'price_tss_y', quantity: 1 },
			{ price: 'price_sla_y' }
		]);
	});

	test('adding the SLA alone keeps the plan at its (frozen) price', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: { data: [item('si_plan', 'price_tss_frozen', PRODUCTS.tss)] }
		});

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			sla: true
		});

		expect(statusOf(response)).toBe(200);
		expect(updatedItems()).toEqual([{ price: 'price_sla' }]);
	});

	test('a plan change that leaves the SLA out of the request keeps it', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: {
				data: [
					item('si_plan', 'price_tss', PRODUCTS.tss),
					item('si_sla', 'price_sla', PRODUCTS.sla)
				]
			}
		});

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_tss_y'
		});

		expect(updatedItems()).toEqual([
			{ id: 'si_plan', price: 'price_tss_y', quantity: 1 },
			{ id: 'si_sla', price: 'price_sla_y', quantity: 1 }
		]);
	});

	test('the SLA alone is refused while the plan is still billed per seat', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: {
				data: [
					item('si_base', 'price_ss_base', PRODUCTS.ssBase),
					item('si_seat', 'price_tss_frozen', PRODUCTS.tss, 3)
				]
			}
		});

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			sla: true
		});

		expect(statusOf(response)).toBe(409);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test('removing the SLA deletes its item', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: {
				data: [
					item('si_plan', 'price_tss', PRODUCTS.tss),
					item('si_sla', 'price_sla', PRODUCTS.sla)
				]
			}
		});

		await changePlan(owner, { orgId: org.id, subscriptionId: VICTIM_SUBSCRIPTION.id, sla: false });

		expect(updatedItems()).toEqual([{ id: 'si_sla', deleted: true }]);
	});

	test('moving to Secret Service drops the SLA', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: {
				data: [
					item('si_plan', 'price_tss', PRODUCTS.tss),
					item('si_sla', 'price_sla', PRODUCTS.sla)
				]
			}
		});

		await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_ss'
		});

		expect(updatedItems()).toEqual([
			{ id: 'si_plan', price: 'price_ss', quantity: 1 },
			{ id: 'si_sla', deleted: true }
		]);
	});

	test('the SLA is refused with Secret Service', async () => {
		const { owner, org } = await orgWith(1, 'cus_victim');

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_ss',
			sla: true
		});

		expect(statusOf(response)).toBe(400);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("an org can't move to a plan whose member limit it exceeds", async () => {
		const { owner, org } = await orgWith(11, 'cus_victim');
		stripe.subscriptions.retrieve.mockResolvedValue({
			...VICTIM_SUBSCRIPTION,
			items: { data: [item('si_plan', 'price_tss', PRODUCTS.tss)] }
		});

		const response = await changePlan(owner, {
			orgId: org.id,
			subscriptionId: VICTIM_SUBSCRIPTION.id,
			priceId: 'price_ss'
		});

		expect(statusOf(response)).toBe(409);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});
});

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
		['a retired price', 'price_secret_retired'],
		['a price without a plan lookup key', 'price_ss_seat'],
		['the SLA on its own', 'price_sla'],
		['an unknown price', 'price_made_up']
	])('a personal checkout rejects %s', async (_, priceId) => {
		const buyer = await createUser();

		const response = await checkout(buyer, { priceId, currency: 'usd' });

		expect(statusOf(response)).toBe(400);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});

	test('an org checkout charges one flat plan item', async () => {
		const { owner, org } = await orgWith(3);

		const response = await checkout(owner, { orgId: org.id, priceId: 'price_ss', currency: 'usd' });

		expect(statusOf(response)).toBe(200);
		expect(sessionParams().line_items).toEqual([{ price: 'price_ss', quantity: 1 }]);
	});

	test.each([
		['monthly', 'price_tss', 'price_sla'],
		['yearly', 'price_tss_y', 'price_sla_y']
	])('a %s Top Secret Service checkout adds the SLA of the same interval', async (_, p, sla) => {
		const { owner, org } = await orgWith(1);

		await checkout(owner, { orgId: org.id, priceId: p, currency: 'usd', sla: true });

		expect(sessionParams().line_items).toEqual([
			{ price: p, quantity: 1 },
			{ price: sla, quantity: 1 }
		]);
	});

	test.each([
		['for a personal plan', { priceId: 'price_secret' }],
		['for a per-seat price', { priceId: 'price_ss_seat' }],
		['for a base fee', { priceId: 'price_ss_base' }],
		['with the SLA on Secret Service', { priceId: 'price_ss', sla: true }]
	])('an org checkout is rejected %s', async (_, body) => {
		const { owner, org } = await orgWith(1);

		const response = await checkout(owner, { orgId: org.id, currency: 'usd', ...body });

		expect(statusOf(response)).toBe(400);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});

	test('a personal checkout is rejected with the SLA', async () => {
		const buyer = await createUser();

		const response = await checkout(buyer, { priceId: 'price_secret', currency: 'usd', sla: true });

		expect(statusOf(response)).toBe(400);
	});

	test('pending invites count against the member limit at checkout', async () => {
		const { owner, org } = await orgWith(9);
		await createInvite(org.id, owner.id);
		await createInvite(org.id, owner.id);

		const response = await checkout(owner, { orgId: org.id, priceId: 'price_ss', currency: 'usd' });

		expect(statusOf(response)).toBe(409);
		expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
	});

	test('expired invites do not count against the member limit', async () => {
		const { owner, org } = await orgWith(10);
		await createInvite(org.id, owner.id, { expiresAt: new Date(Date.now() - 1000) });

		const response = await checkout(owner, { orgId: org.id, priceId: 'price_ss', currency: 'usd' });

		expect(statusOf(response)).toBe(200);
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

	test('a personal plan change needs a price', async () => {
		const owner = await createUser({ stripeCustomerId: 'cus_victim' });

		const response = await changePlan(owner, { subscriptionId: VICTIM_SUBSCRIPTION.id, sla: true });

		expect(statusOf(response)).toBe(400);
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});
});
