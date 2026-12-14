import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { organization, stripeWebhookEvent, user, whiteLabelSite } from '#lib/server/db/schema.ts';
import type { CrmContact } from '#lib/server/email/types.ts';
import stripeInstance from '#lib/server/stripe.ts';
import { invoke } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite
} from '#test/integration/factories.ts';

// Live Stripe state the handler reads back; the signature check stays real.
const stripeState = vi.hoisted(() => ({
	active: null as { status: string; cancel_at_period_end?: boolean } | null,
	tier: 'Top Secret',
	/** Milliseconds each Stripe read takes, to make deliveries overlap. */
	latency: 0
}));
vi.mock('#lib/server/stripe.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/stripe.ts')>()),
	getActiveSubscription: vi.fn(async () => {
		await new Promise((resolve) => setTimeout(resolve, stripeState.latency));
		return stripeState.active;
	}),
	deriveTierFromSubscription: vi.fn(async () => stripeState.tier)
}));
const mail = vi.hoisted(() => ({ trialStart: vi.fn() }));
vi.mock('#lib/server/transactional-email.ts', () => ({
	sendSubscriptionTrialStartEmail: mail.trialStart
}));
const crm = vi.hoisted(() => ({
	configured: true,
	upsert: vi.fn<(contact: CrmContact) => Promise<void>>(async () => {}),
	delete: vi.fn(async () => {}),
	import: vi.fn(async () => {}),
	defineAttributes: vi.fn(async () => {})
}));
vi.mock('#lib/server/email/index.ts', () => ({ getAudiences: () => crm }));

const { POST } = await import('./+server');

const WEBHOOK_SECRET = 'whsec_test_dummy'; // .env.test
let eventCounter = 0;

const subscriptionEvent = (
	customer: string,
	type: Stripe.Event['type'] = 'customer.subscription.updated',
	id = `evt_test_${++eventCounter}`
) => ({
	id,
	object: 'event',
	type,
	data: { object: { id: 'sub_test', object: 'subscription', customer } }
});

const deliver = async (event: object, { signature }: { signature?: string } = {}) => {
	const payload = JSON.stringify(event);
	const header =
		signature ??
		stripeInstance.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
	return invoke(POST, {
		method: 'POST',
		headers: { 'stripe-signature': header, 'content-type': 'application/json' },
		json: event
	});
};

const eventRow = async (eventId: string) =>
	(await db.select().from(stripeWebhookEvent).where(eq(stripeWebhookEvent.eventId, eventId)))[0];

const tierOf = async (userId: string) =>
	(await db.select().from(user).where(eq(user.id, userId)))[0].subscriptionTier;

beforeEach(() => {
	stripeState.active = { status: 'active' };
	stripeState.tier = TierOptions.TOP_SECRET;
	stripeState.latency = 0;
	mail.trialStart.mockClear();
	crm.upsert.mockClear();
});

describe('POST /api/v1/webhooks: verification and idempotency', () => {
	test('rejects a bad signature and records nothing', async () => {
		const event = subscriptionEvent('cus_x');

		const response = await deliver(event, { signature: 't=1,v1=deadbeef' });

		expect(response.status).toBe(400);
		expect(await eventRow(event.id)).toBeUndefined();
	});

	test('a duplicate delivery of a processed event is a no-op', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_dup' });
		stripeState.active = { status: 'trialing' };
		const event = subscriptionEvent('cus_dup', 'customer.subscription.created');

		await deliver(event);
		const second = await deliver(event);

		expect(await second.json()).toMatchObject({ duplicate: true });
		expect(mail.trialStart).toHaveBeenCalledTimes(1);
		expect(await tierOf(account.id)).toBe(TierOptions.TOP_SECRET);
	});

	test('a delivery that arrives while the first is still processing is retried later, not run twice', async () => {
		await createUser({ stripeCustomerId: 'cus_inflight' });
		stripeState.active = { status: 'trialing' };
		const event = subscriptionEvent('cus_inflight', 'customer.subscription.created');
		// The first delivery has recorded the event and is still working on it.
		await db.insert(stripeWebhookEvent).values({
			eventId: event.id,
			type: event.type,
			customerId: 'cus_inflight',
			payload: event,
			status: 'received'
		});

		const response = await deliver(event);

		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(mail.trialStart).not.toHaveBeenCalled();
	});

	test('two simultaneous retries of a failed event run it only once', async () => {
		await createUser({ stripeCustomerId: 'cus_race' });
		stripeState.active = { status: 'trialing' };
		const event = subscriptionEvent('cus_race', 'customer.subscription.created');
		await db.insert(stripeWebhookEvent).values({
			eventId: event.id,
			type: event.type,
			customerId: 'cus_race',
			payload: event,
			status: 'failed'
		});

		// Slow Stripe reads keep the first delivery busy while the second arrives.
		stripeState.latency = 100;
		const responses = await Promise.all([deliver(event), deliver(event)]);

		expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(mail.trialStart).toHaveBeenCalledTimes(1);
		expect((await eventRow(event.id)).status).toBe('processed');
	});

	test('a delivery stuck in "received" for long is reprocessed', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_stuck' });
		const event = subscriptionEvent('cus_stuck');
		await db.insert(stripeWebhookEvent).values({
			eventId: event.id,
			type: event.type,
			customerId: 'cus_stuck',
			payload: event,
			status: 'received',
			createdAt: new Date(Date.now() - 60 * 60 * 1000)
		});

		const response = await deliver(event);

		expect(response.status).toBe(200);
		expect(await tierOf(account.id)).toBe(TierOptions.TOP_SECRET);
		expect((await eventRow(event.id)).status).toBe('processed');
	});
});

describe('POST /api/v1/webhooks: tier resolution', () => {
	test('upgrades the user who owns the customer', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_user' });

		const response = await deliver(subscriptionEvent('cus_user'));

		expect(response.status).toBe(200);
		expect(await tierOf(account.id)).toBe(TierOptions.TOP_SECRET);
	});

	test('a plan change updates the CRM contacts it affects', async () => {
		const account = await createUser({ stripeCustomerId: 'cus_crm_user' });
		await deliver(subscriptionEvent('cus_crm_user'));
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({
				email: account.email,
				attributes: expect.objectContaining({ PLAN: TierOptions.TOP_SECRET })
			})
		);

		// An org plan reaches every member.
		const owner = await createUser();
		const member = await createUser();
		await createOrganization(
			[
				{ userId: owner.id, role: MembershipRole.OWNER },
				{ userId: member.id, role: MembershipRole.MEMBER }
			],
			{ stripeCustomerId: 'cus_crm_org' }
		);
		stripeState.tier = TierOptions.SECRET_SERVICE;
		crm.upsert.mockClear();

		await deliver(subscriptionEvent('cus_crm_org'));

		const synced = crm.upsert.mock.calls.map(([contact]) => contact);
		expect(synced.map((contact) => contact.email).sort()).toEqual(
			[owner.email, member.email].sort()
		);
		expect(
			synced.every((contact) => contact.attributes.ORG_PLAN === TierOptions.SECRET_SERVICE)
		).toBe(true);
	});

	test('upgrades the organization when the customer is an org', async () => {
		const owner = await createUser({ stripeCustomerId: 'cus_org' });
		const org = await createOrganization([], { stripeCustomerId: 'cus_org' });
		stripeState.tier = TierOptions.SECRET_SERVICE;

		await deliver(subscriptionEvent('cus_org'));

		const [row] = await db.select().from(organization).where(eq(organization.id, org.id));
		expect(row.subscriptionTier).toBe(TierOptions.SECRET_SERVICE);
		expect(await tierOf(owner.id)).toBe(TierOptions.CONFIDENTIAL);
	});

	test('downgrades and unpublishes the white-label site when nothing is active', async () => {
		const account = await createUser({
			stripeCustomerId: 'cus_cancel',
			subscriptionTier: TierOptions.TOP_SECRET
		});
		const site = await createWhiteLabelSite({ userId: account.id, published: true });
		stripeState.active = null;

		await deliver(subscriptionEvent('cus_cancel', 'customer.subscription.deleted'));

		expect(await tierOf(account.id)).toBe(TierOptions.CONFIDENTIAL);
		const [siteRow] = await db.select().from(whiteLabelSite).where(eq(whiteLabelSite.id, site.id));
		expect(siteRow.published).toBe(false);
	});

	test('an active subscription with no matching account fails, so Stripe retries', async () => {
		// A paying customer whose account link was not written (yet): marking this
		// processed would leave them charged and never upgraded.
		const event = subscriptionEvent('cus_unknown');

		const response = await deliver(event);

		expect(response.status).toBe(500);
		expect((await eventRow(event.id)).status).toBe('failed');
	});

	test('events for a deleted account whose subscription runs to period end are acknowledged', async () => {
		// Deleting an account or org cancels at period end: the subscription stays
		// active in Stripe after the row is gone, and its events keep coming.
		stripeState.active = { status: 'active', cancel_at_period_end: true };
		const event = subscriptionEvent('cus_deleted_account');

		const response = await deliver(event);

		expect(response.status).toBe(200);
		expect((await eventRow(event.id)).status).toBe('processed');
	});

	test('a cancellation for a customer with no account (e.g. deleted) is acknowledged', async () => {
		stripeState.active = null;
		const event = subscriptionEvent('cus_deleted_account', 'customer.subscription.deleted');

		const response = await deliver(event);

		expect(response.status).toBe(200);
		expect((await eventRow(event.id)).status).toBe('processed');
	});
});
