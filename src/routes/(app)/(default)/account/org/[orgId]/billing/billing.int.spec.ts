import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '$lib/data/enums';
import { invoke } from '$test/integration/event';
import {
	createInvite,
	createOrganization,
	createUser,
	sessionUser
} from '$test/integration/factories';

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

const subscription = (status: string, withSla = false) => ({
	id: `sub_${status}`,
	status,
	items: {
		data: [
			{
				quantity: 1,
				plan: { product: 'prod_tss', amount: 3900, interval: 'month', currency: 'usd' }
			},
			...(withSla
				? [
						{
							quantity: 1,
							plan: { product: 'prod_sla', amount: 29000, interval: 'year', currency: 'usd' }
						}
					]
				: [])
		]
	}
});

/** Runs the org layout, then the billing page with the layout's data as parent. */
const loadBillingWith = async (status: string, { withSla = false, invites = 0 } = {}) => {
	stripe.customers.retrieve.mockResolvedValue({
		id: 'cus_org',
		subscriptions: { data: [subscription(status, withSla)] }
	});
	const owner = await createUser();
	const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
		stripeCustomerId: 'cus_org',
		subscriptionTier: TierOptions.TOP_SECRET_SERVICE
	});
	for (let i = 0; i < invites; i++) await createInvite(org.id, owner.id);
	const init = { params: { orgId: org.id }, locals: { user: sessionUser(owner) } };
	const layout = await invoke(layoutLoad, init);
	return { org, data: await invoke(load, { ...init, parent: async () => layout }) };
};

beforeEach(() => {
	stripe.invoices.list.mockReset().mockResolvedValue({ data: [] });
	stripe.products.retrieve
		.mockReset()
		.mockImplementation(async (id: string) =>
			id === 'prod_sla'
				? { id, name: 'Support & Availability SLA', metadata: { addon: 'sla' } }
				: { id, name: 'Top Secret Service', metadata: {} }
		);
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
				planName: TierOptions.TOP_SECRET_SERVICE,
				hasSla: false
			});
			// The link creates the portal session on click, not on every page view.
			expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
		}
	);

	test('shows members and pending invites against the plan limit', async () => {
		const { data } = await loadBillingWith('active', { invites: 2 });

		expect(data).toMatchObject({ memberCount: 3, memberLimit: 25 });
	});

	test('an SLA item counts as the add-on and towards the monthly cost', async () => {
		const { data } = await loadBillingWith('active', { withSla: true });

		expect(data).toMatchObject({ hasSla: true, monthlyAmountCents: 3900 + 29000 / 12 });
	});
});
