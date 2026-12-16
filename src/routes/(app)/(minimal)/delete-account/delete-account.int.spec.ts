import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { authenticateApiKey } from '#lib/server/api-auth.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, organization, user as userTable } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	issueApiKey,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

// Fake the Stripe client itself, so the real helpers in #lib/server/stripe run.
const stripe = vi.hoisted(() => ({
	customers: { retrieve: vi.fn() },
	subscriptions: { update: vi.fn(), cancel: vi.fn() }
}));
vi.mock('stripe', () => ({
	default: vi.fn(function () {
		return stripe;
	})
}));

const { actions } = await import('./+page.server');

const customerWith = (...subscriptions: { id: string; status: string }[]) => ({
	id: 'cus_x',
	subscriptions: { data: subscriptions }
});

const deleteAccount = async (account: User) => {
	try {
		return await invoke(actions.deleteAccount, {
			superform: { confirm: true },
			locals: {
				user: sessionUser(account),
				session: { id: 'session_x', userId: account.id, expiresAt: new Date(Date.now() + 60_000) }
			}
		});
	} catch (e) {
		if (isRedirect(e)) return e;
		throw e;
	}
};

const userExists = async (id: string) =>
	(await db.select().from(userTable).where(eq(userTable.id, id))).length === 1;

beforeEach(() => {
	stripe.customers.retrieve.mockReset().mockResolvedValue(customerWith());
	stripe.subscriptions.update.mockReset().mockResolvedValue({});
	stripe.subscriptions.cancel.mockReset().mockResolvedValue({});
});

describe('deleteAccount: billing', () => {
	test('deleting an account during its trial cancels the subscription without charging', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_trial' });
		stripe.customers.retrieve.mockResolvedValue(
			customerWith({ id: 'sub_trial', status: 'trialing' })
		);

		await deleteAccount(account);

		expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_trial');
		// Ending the trial early (trial_end: 'now') bills a full period at once.
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
		expect(await userExists(account.id)).toBe(false);
	});

	test('deleting an account with a paid subscription ends it right away', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_paid' });
		stripe.customers.retrieve.mockResolvedValue(customerWith({ id: 'sub_paid', status: 'active' }));

		await deleteAccount(account);

		expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_paid');
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});

	test("a trialing subscription of an organization deleted with the account isn't charged", async () => {
		const account = await createUser();
		const org = await createOrganization([{ userId: account.id, role: MembershipRole.OWNER }]);
		await db
			.update(organization)
			.set({ stripeCustomerId: 'cus_org' })
			.where(eq(organization.id, org.id));
		stripe.customers.retrieve.mockResolvedValue(
			customerWith({ id: 'sub_org_trial', status: 'trialing' })
		);

		await deleteAccount(account);

		expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_org_trial');
		expect(stripe.subscriptions.update).not.toHaveBeenCalled();
	});
});

describe('deleteAccount: API keys', () => {
	const keyExists = async (id: string) =>
		(await db.select().from(apiKey).where(eq(apiKey.id, id))).length === 1;

	test("removes the account's personal keys but keeps the organization keys it created", async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const coOwner = await createUser();
		const org = await createOrganization(
			[
				{ userId: account.id, role: MembershipRole.OWNER },
				{ userId: coOwner.id, role: MembershipRole.OWNER }
			],
			{ subscriptionTier: TierOptions.TOP_SECRET_SERVICE }
		);
		const personalKey = await issueApiKey({ userId: account.id });
		const organizationKey = await issueApiKey({ userId: account.id, organizationId: org.id });

		await deleteAccount(account);

		expect(await userExists(account.id)).toBe(false);
		expect(await keyExists(personalKey.id)).toBe(false);
		// The organization's integration keeps working without the person who set it up.
		const result = await authenticateApiKey(
			new Request('http://localhost/api/v1/secrets', {
				headers: { authorization: `Bearer ${organizationKey.token}` }
			}),
			{ scope: ApiKeyScope.SECRETS_WRITE }
		);
		expect(result.ok && result.auth.organizationId).toBe(org.id);
		expect(result.ok && result.auth.user).toBeNull();
	});
});
