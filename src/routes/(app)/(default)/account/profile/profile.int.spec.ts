import { beforeEach, describe, expect, test, vi } from 'vitest';

import { invoke } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

// Fake the Stripe client itself, so the real helpers in #lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	customers: { retrieve: vi.fn() },
	invoices: { list: vi.fn() },
	products: { retrieve: vi.fn() },
	billingPortal: { sessions: { create: vi.fn() } }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const { load } = await import('./+page.server');

const subscription = (status: string) => ({
	id: `sub_${status}`,
	status,
	items: { data: [{ plan: { product: 'prod_secret' } }] }
});

const loadProfileWith = async (...subscriptions: ReturnType<typeof subscription>[]) => {
	stripe.customers.retrieve.mockResolvedValue({
		id: 'cus_x',
		subscriptions: { data: subscriptions }
	});
	const account = await createUser({ stripeCustomerId: 'cus_x' });
	return invoke(load, { locals: { user: sessionUser(account) } });
};

beforeEach(() => {
	stripe.invoices.list.mockReset().mockResolvedValue({ data: [] });
	stripe.products.retrieve.mockReset().mockResolvedValue({ name: 'Secret' });
	stripe.billingPortal.sessions.create
		.mockReset()
		.mockResolvedValue({ url: 'https://billing.stripe.com/p/session_x' });
});

describe('profile: billing', () => {
	test('an active subscription links to the billing portal', async () => {
		const data = await loadProfileWith(subscription('active'));

		expect(data).toMatchObject({
			subscription: { status: 'active' },
			stripePortalUrl: '/account/billing-portal?return=profile'
		});
	});

	// A declined renewal leaves the subscription past_due. Checkout then refuses
	// a new plan and points to the billing settings, so they must offer the portal.
	test.each(['past_due', 'unpaid'])(
		'a %s subscription still links to the billing portal, to pay the open invoice',
		async (status) => {
			const data = await loadProfileWith(subscription(status));

			expect(data).toMatchObject({
				subscription: { status },
				stripePortalUrl: '/account/billing-portal?return=profile'
			});
		}
	);

	test('viewing the page creates no portal session (the link creates it on click)', async () => {
		await loadProfileWith(subscription('active'));

		expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
	});

	test('a live subscription is shown before an unpaid one', async () => {
		const data = await loadProfileWith(subscription('past_due'), subscription('active'));

		expect(data).toMatchObject({ subscription: { status: 'active' } });
	});

	test('without a subscription there is no portal link', async () => {
		const data = await loadProfileWith();

		expect(data).toMatchObject({ subscription: null, stripePortalUrl: null });
		expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
	});
});
