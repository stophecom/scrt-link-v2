import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '#lib/data/enums.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import { createOrganization, createUser, sessionUser } from '#test/integration/factories.ts';

// Fake the Stripe client itself, so the real helpers in #lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	billingPortal: { sessions: { create: vi.fn() } }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const { GET } = await import('./+server');

const PORTAL = 'https://billing.stripe.com/p/session_x';

/** The HTTP error the handler refuses with. */
const refusal = (query: string, user: Parameters<typeof sessionUser>[0] | null) =>
	orHttpError(
		invoke(GET, {
			url: `http://localhost:5173/account/billing-portal${query}`,
			locals: { user: user ? sessionUser(user) : null }
		})
	);

/** SvelteKit's redirect() throws a Redirect ({ status, location }): catch it. */
const redirectOf = async (pending: unknown) => {
	try {
		await pending;
	} catch (thrown) {
		return thrown as { status: number; location: string };
	}
	throw new Error('Expected a redirect');
};

beforeEach(() => {
	stripe.billingPortal.sessions.create.mockReset().mockResolvedValue({ url: PORTAL });
});

describe('billing portal link', () => {
	test('opens the portal for the user’s own billing account, returning to the profile', async () => {
		const subscriber = await createUser({ stripeCustomerId: 'cus_me' });

		const result = await redirectOf(
			invoke(GET, {
				url: 'http://localhost:5173/account/billing-portal?return=profile',
				locals: { user: sessionUser(subscriber) }
			})
		);

		expect(result).toMatchObject({ status: 303, location: PORTAL });
		expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith(
			expect.objectContaining({
				customer: 'cus_me',
				return_url: expect.stringMatching(/\/account\/profile$/)
			})
		);
	});

	test('returns to the pricing page when asked, and ignores unknown return targets', async () => {
		const subscriber = await createUser({ stripeCustomerId: 'cus_me' });
		const open = (query: string) =>
			redirectOf(
				invoke(GET, {
					url: `http://localhost:5173/account/billing-portal${query}`,
					locals: { user: sessionUser(subscriber) }
				})
			);

		await open('?return=pricing');
		await open('?return=https://evil.example');

		const returnUrls = stripe.billingPortal.sessions.create.mock.calls.map(
			([params]) => params.return_url
		);
		expect(returnUrls[0]).toMatch(/\/pricing$/);
		expect(returnUrls[1]).toMatch(/^http:\/\/localhost:5173\/.*account\/profile$/);
	});

	test.each([
		['owner', MembershipRole.OWNER, false],
		['billing contact', MembershipRole.MEMBER, true]
	])('an organization %s can open the organization’s portal', async (_, role, isBillingOwner) => {
		const viewer = await createUser();
		const org = await createOrganization([{ userId: viewer.id, role }], {
			stripeCustomerId: 'cus_org',
			billingOwnerId: isBillingOwner ? viewer.id : null
		});

		const result = await redirectOf(
			invoke(GET, {
				url: `http://localhost:5173/account/billing-portal?org=${org.id}`,
				locals: { user: sessionUser(viewer) }
			})
		);

		expect(result).toMatchObject({ status: 303, location: PORTAL });
		expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith(
			expect.objectContaining({
				customer: 'cus_org',
				return_url: expect.stringMatching(new RegExp(`/account/org/${org.id}/billing$`))
			})
		);
	});

	test.each([MembershipRole.ADMIN, MembershipRole.MEMBER])(
		'an organization %s who is not the billing contact is refused',
		async (role) => {
			const viewer = await createUser();
			const org = await createOrganization([{ userId: viewer.id, role }], {
				stripeCustomerId: 'cus_org'
			});

			expect(await refusal(`?org=${org.id}`, viewer)).toMatchObject({ status: 403 });
			expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
		}
	);

	test('someone outside the organization is refused', async () => {
		const outsider = await createUser();
		const org = await createOrganization([], { stripeCustomerId: 'cus_org' });

		expect(await refusal(`?org=${org.id}`, outsider)).toMatchObject({ status: 403 });
		expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
	});

	test('without a billing account there is nothing to open', async () => {
		const noCustomer = await createUser();

		expect(await refusal('', noCustomer)).toMatchObject({ status: 404 });
	});

	test('a signed-out visitor is refused', async () => {
		expect(await refusal('', null)).toMatchObject({ status: 401 });
		expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
	});
});
