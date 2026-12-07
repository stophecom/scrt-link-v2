import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '$lib/data/enums';
import { invoke } from '$test/integration/event';
import { createOrganization, createUser, sessionUser } from '$test/integration/factories';

// Fake the Stripe client itself, so the real helpers in $lib/server/stripe run.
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

const { load: layoutLoad } = await import('../+layout.server');
const { load } = await import('./+page.server');

const subscription = (status: string) => ({
	id: `sub_${status}`,
	status,
	items: {
		data: [
			{ quantity: 3, plan: { product: 'prod_ss', amount: 500, interval: 'month', currency: 'usd' } }
		]
	}
});

/** Runs the org layout, then the billing page with the layout's data as parent. */
const loadBillingWith = async (status: string) => {
	stripe.customers.retrieve.mockResolvedValue({
		id: 'cus_org',
		subscriptions: { data: [subscription(status)] }
	});
	const owner = await createUser();
	const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
		stripeCustomerId: 'cus_org'
	});
	const init = { params: { orgId: org.id }, locals: { user: sessionUser(owner) } };
	const layout = await invoke(layoutLoad, init);
	return { org, data: await invoke(load, { ...init, parent: async () => layout }) };
};

beforeEach(() => {
	stripe.invoices.list.mockReset().mockResolvedValue({ data: [] });
	stripe.products.retrieve.mockReset().mockResolvedValue({ name: 'Secret Service' });
	stripe.billingPortal.sessions.create
		.mockReset()
		.mockResolvedValue({ url: 'https://billing.stripe.com/p/session_org' });
});

describe('organization billing', () => {
	test.each(['active', 'past_due', 'unpaid'])(
		'a %s subscription links to the billing portal',
		async (status) => {
			const { org, data } = await loadBillingWith(status);

			expect(data).toMatchObject({
				orgSubscription: { status },
				stripePortalUrl: `/account/billing-portal?org=${org.id}`,
				seatCount: 3
			});
			// The link creates the portal session on click, not on every page view.
			expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
		}
	);
});
