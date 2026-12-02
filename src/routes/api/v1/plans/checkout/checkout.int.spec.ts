import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '$lib/data/enums';

import { makeEvent } from '../../../../../test/integration/event';
import { createOrganization, createUser } from '../../../../../test/integration/factories';

const stripe = vi.hoisted(() => ({
	subscriptions: {
		retrieve: vi.fn(),
		update: vi.fn()
	}
}));
vi.mock('$lib/server/stripe', () => ({ default: stripe }));

const { PUT } = await import('./+server');

const VICTIM_SUBSCRIPTION = {
	id: 'sub_victim',
	customer: 'cus_victim',
	items: { data: [{ id: 'si_seat', price: { lookup_key: 'top_secret_monthly' } }] }
};

const changePlan = async (user: Awaited<ReturnType<typeof createUser>>, body: object) => {
	const { event } = makeEvent({ method: 'PUT', json: body, locals: { user } as never });
	try {
		return await PUT(event as never);
	} catch (e) {
		if (isHttpError(e)) return e;
		throw e;
	}
};

beforeEach(() => {
	stripe.subscriptions.retrieve.mockReset().mockResolvedValue(VICTIM_SUBSCRIPTION);
	stripe.subscriptions.update.mockReset().mockResolvedValue({});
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
			priceId: 'price_new'
		});

		expect(response).toBeInstanceOf(Response);
		expect(stripe.subscriptions.update).toHaveBeenCalledWith(
			VICTIM_SUBSCRIPTION.id,
			expect.objectContaining({ items: [{ id: 'si_seat', price: 'price_new' }] })
		);
	});
});
