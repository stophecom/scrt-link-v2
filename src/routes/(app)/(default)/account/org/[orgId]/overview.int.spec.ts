import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '#lib/data/enums.ts';
import { invoke, loaded, orHttpError } from '#test/integration/event.ts';
import { createOrganization, createUser, sessionUser } from '#test/integration/factories.ts';

// Fake the Stripe client itself, so the real helpers in #lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	customers: { retrieve: vi.fn() }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const { load: layoutLoad } = await import('./+layout.server');
const { load } = await import('./+page.server');

/** Runs the org layout, then the overview page, and merges their data as SvelteKit does. */
const loadOverviewAs = async (
	role: MembershipRole,
	stripeCustomerId: string | null = 'cus_org'
) => {
	const viewer = await createUser();
	const org = await createOrganization([{ userId: viewer.id, role }], { stripeCustomerId });
	const init = { params: { orgId: org.id }, locals: { user: sessionUser(viewer) } };
	const layout = loaded(await invoke(layoutLoad, init));
	const page = loaded(await invoke(load, { ...init, parent: async () => layout }));
	return { ...layout, ...page };
};

beforeEach(() => {
	stripe.customers.retrieve.mockReset().mockResolvedValue({
		id: 'cus_org',
		subscriptions: { data: [{ id: 'sub_1', status: 'active', items: { data: [] } }] }
	});
});

describe('organization overview', () => {
	test.each([MembershipRole.OWNER, MembershipRole.ADMIN])(
		'an %s sees the active subscription (the members card shows the seat count)',
		async (role) => {
			const data = await loadOverviewAs(role);

			expect(data.orgSubscription).toMatchObject({ id: 'sub_1', status: 'active' });
			expect(data.org.role).toBe(role);
			expect(data.orgWithMembers.members).toHaveLength(1);
		}
	);

	test('an organization without a Stripe customer has no subscription', async () => {
		const data = await loadOverviewAs(MembershipRole.OWNER, null);

		expect(data.orgSubscription).toBeNull();
		expect(stripe.customers.retrieve).not.toHaveBeenCalled();
	});

	test('a member does not need the subscription, so Stripe is not asked', async () => {
		const data = await loadOverviewAs(MembershipRole.MEMBER);

		expect(data.orgSubscription).toBeNull();
		expect(stripe.customers.retrieve).not.toHaveBeenCalled();
	});

	test('the layout every org page waits for does not call Stripe', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			stripeCustomerId: 'cus_org'
		});

		const layout = await invoke(layoutLoad, {
			params: { orgId: org.id },
			locals: { user: sessionUser(owner) }
		});

		expect(layout).toMatchObject({
			org: { id: org.id, role: MembershipRole.OWNER },
			isOrgOwner: true
		});
		expect(stripe.customers.retrieve).not.toHaveBeenCalled();
	});

	test('a non-member is refused', async () => {
		const outsider = await createUser();
		const org = await createOrganization([]);

		expect(
			await orHttpError(
				invoke(layoutLoad, { params: { orgId: org.id }, locals: { user: sessionUser(outsider) } })
			)
		).toMatchObject({ status: 403 });
	});
});
