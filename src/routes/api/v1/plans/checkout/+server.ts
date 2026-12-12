import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';

import { TRIAL_PERIOD_DAYS } from '#lib/client/constants.ts';
import { getBaseUrl } from '#lib/constants.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { getOrgMemberLimit } from '#lib/data/plans.ts';
import { getAbsoluteLocalizedUrl } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { organization, user } from '#lib/server/db/schema.ts';
import {
	countOrgSeatsInUse,
	getOrganizationsByUserId,
	getOrgBillingEmail
} from '#lib/server/organization.ts';
import {
	type BillingInterval,
	describePrice,
	getPlans,
	ORG_PLANS,
	PERSONAL_PLANS,
	type PlanTier,
	SLA_PLAN
} from '#lib/server/plans.ts';
import stripeInstance, { isSlaProduct } from '#lib/server/stripe.ts';

import type { RequestEvent } from '../$types';

const retrievePrice = async (priceId: unknown) => {
	if (typeof priceId !== 'string' || !priceId) return null;
	try {
		return await stripeInstance.prices.retrieve(priceId);
	} catch {
		return null;
	}
};

/**
 * Checkout takes the price id from the client, so it is checked against the
 * catalog: an active price on sale (found by lookup key) for a plan of this
 * context (personal or organization). Otherwise a crafted request could buy an
 * org plan as a personal one or pick a retired price. The SLA is never taken
 * from the client: the server picks the SLA price of the plan's interval.
 */
const assertPlanPrice = async ({ priceId, isOrg }: { priceId: unknown; isOrg: boolean }) => {
	const price = await retrievePrice(priceId);
	const sold = price?.active ? describePrice(price) : null;
	const allowed: string[] = isOrg ? ORG_PLANS : PERSONAL_PLANS;
	if (!price || !sold || !allowed.includes(sold.tier)) {
		error(400, 'Invalid plan price.');
	}
	return { price, tier: sold.tier as PlanTier, interval: sold.interval };
};

/** The SLA price for a plan and interval; refuses the SLA with any other plan. */
const slaPriceFor = async (tier: PlanTier, interval: BillingInterval) => {
	if (tier !== SLA_PLAN) error(400, 'The SLA is only available with Top Secret Service.');
	const sla = (await getPlans()).find((plan) => plan.name === SLA_PLAN)?.addons?.sla;
	if (!sla) error(503, 'The SLA is currently not available.');
	return interval === 'year' ? sla.yearly : sla.monthly;
};

/** The plan a subscription item is for, from its (expanded) product's name. */
const currentPlanTier = (item: Stripe.SubscriptionItem): PlanTier | null => {
	const product = item.price.product;
	if (typeof product !== 'object' || product.deleted) return null;
	const tiers: string[] = [...PERSONAL_PLANS, ...ORG_PLANS];
	return tiers.includes(product.name) ? (product.name as PlanTier) : null;
};

/** An organization can't move to a plan whose member limit it already exceeds. */
const assertOrgFitsPlan = async (orgId: string, tier: PlanTier) => {
	const limit = getOrgMemberLimit(tier);
	if (!limit) return;
	const { total } = await countOrgSeatsInUse(orgId);
	if (total > limit) {
		error(409, m.checkout_too_many_members({ limit, count: total }));
	}
};

/**
 * One live subscription per customer: a second checkout would bill twice for
 * one tier (plan changes go through PUT). And the trial is for first-time
 * subscribers only, not for every re-subscription.
 */
const getSubscriptionHistory = async (customerId: string) => {
	const { data } = await stripeInstance.subscriptions.list({
		customer: customerId,
		status: 'all',
		limit: 100
	});
	const neverStarted = ['incomplete', 'incomplete_expired'];
	return {
		hasLiveSubscription: data.some((sub) => ['active', 'trialing'].includes(sub.status)),
		hasUnpaidSubscription: data.some((sub) => ['past_due', 'unpaid'].includes(sub.status)),
		hasSubscribedBefore: data.some((sub) => !neverStarted.includes(sub.status))
	};
};

const assertCanStartSubscription = async (customerId: string | null) => {
	if (!customerId) return { trialEligible: true };
	const { hasLiveSubscription, hasUnpaidSubscription, hasSubscribedBefore } =
		await getSubscriptionHistory(customerId);
	if (hasLiveSubscription) {
		error(409, 'This account already has a subscription. Change the plan instead.');
	}
	// The pricing page offers plan changes only for active subscriptions, so an
	// unpaid one lands here: point the customer at the fix rather than a 2nd plan.
	if (hasUnpaidSubscription) {
		error(
			409,
			'Your subscription has an unpaid invoice. Please update your payment method in the billing settings.'
		);
	}
	return { trialEligible: !hasSubscribedBefore };
};

export const POST = async ({ locals, request }: RequestEvent) => {
	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	const body = await request.json();
	const { priceId, currency, orgId } = body;
	const withSla = body.sla === true;

	// Org plan checkout
	if (orgId) {
		const userOrgs = await getOrganizationsByUserId(locals.user.id);
		const userOrg = userOrgs.find((o) => o.id === orgId && o.role === MembershipRole.OWNER);
		if (!userOrg) {
			error(403, 'Not allowed. You must be the owner of this organization.');
		}

		const { tier, interval } = await assertPlanPrice({ priceId, isOrg: true });
		const slaPrice = withSla ? await slaPriceFor(tier, interval) : null;
		await assertOrgFitsPlan(orgId, tier);

		const [org] = await db.select().from(organization).where(eq(organization.id, orgId)).limit(1);
		const { trialEligible } = await assertCanStartSubscription(org.stripeCustomerId);

		// Get or create Stripe customer for the org
		let stripeCustomerId = org.stripeCustomerId;
		if (!stripeCustomerId) {
			// Seed the customer email from the org's billing owner (not just whoever
			// runs checkout), falling back to the acting user.
			const billingEmail = await getOrgBillingEmail(org.id, locals.user.email);
			const customer = await stripeInstance.customers.create({
				name: org.name,
				email: billingEmail,
				metadata: { organizationId: org.id }
			});
			stripeCustomerId = customer.id;
			await db.update(organization).set({ stripeCustomerId }).where(eq(organization.id, orgId));
		}

		try {
			const params: Stripe.Checkout.SessionCreateParams = {
				locale: 'auto',
				mode: 'subscription',
				allow_promotion_codes: true,
				customer: stripeCustomerId,
				currency,
				line_items: [
					{ price: priceId, quantity: 1 },
					...(slaPrice ? [{ price: slaPrice.id, quantity: 1 }] : [])
				],
				subscription_data: {
					...(trialEligible ? { trial_period_days: TRIAL_PERIOD_DAYS } : {}),
					metadata: { organizationId: orgId }
				},
				success_url: getAbsoluteLocalizedUrl(
					getBaseUrl(),
					'/upgrade-success?session_id={CHECKOUT_SESSION_ID}'
				),
				cancel_url: getAbsoluteLocalizedUrl(getBaseUrl(), '/pricing')
			};
			const checkoutSession = await stripeInstance.checkout.sessions.create(params);
			return json(checkoutSession);
		} catch (e) {
			console.error(e);
			error(404, `Couldn't create checkout session.`);
		}
	}

	// Personal plan checkout
	await assertPlanPrice({ priceId, isOrg: false });
	if (withSla) error(400, 'The SLA is only available with Top Secret Service.');
	const { trialEligible } = await assertCanStartSubscription(locals.user.stripeCustomerId);

	// Get or create Stripe customer for the user
	let stripeCustomerId = locals.user.stripeCustomerId;
	if (!stripeCustomerId) {
		const customer = await stripeInstance.customers.create({
			email: locals.user.email,
			metadata: { userId: locals.user.id }
		});
		stripeCustomerId = customer.id;
		await db.update(user).set({ stripeCustomerId }).where(eq(user.id, locals.user.id));
	}

	try {
		const params: Stripe.Checkout.SessionCreateParams = {
			locale: 'auto',
			mode: 'subscription',
			allow_promotion_codes: true,
			customer: stripeCustomerId,
			currency,
			line_items: [{ price: priceId, quantity: 1 }],
			subscription_data: trialEligible ? { trial_period_days: TRIAL_PERIOD_DAYS } : {},
			success_url: getAbsoluteLocalizedUrl(
				getBaseUrl(),
				'/upgrade-success?session_id={CHECKOUT_SESSION_ID}'
			),
			cancel_url: getAbsoluteLocalizedUrl(getBaseUrl(), '/pricing')
		};

		const checkoutSession: Stripe.Checkout.Session =
			await stripeInstance.checkout.sessions.create(params);

		return json(checkoutSession);
	} catch (e) {
		console.error(e);
		error(404, `Couldn't create checkout session.`);
	}
};

/**
 * Changes the plan and/or the SLA of a live subscription. The subscription
 * ends up with exactly one plan item (quantity 1) and, if asked for, one SLA
 * item on the same interval; any other item (e.g. a per-seat base fee) is
 * removed. Without `priceId` (orgs only) the plan item is kept as it is and
 * only the SLA is added or removed. Changes are prorated; a change of interval
 * is invoiced right away.
 */
export const PUT = async ({ locals, request }: RequestEvent) => {
	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	const body = await request.json();
	const { subscriptionId, priceId, orgId } = body;

	let expectedStripeCustomer: string | null = null;

	if (orgId) {
		const userOrgs = await getOrganizationsByUserId(locals.user.id);
		const userOrg = userOrgs.find((o) => o.id === orgId && o.role === MembershipRole.OWNER);
		if (!userOrg) {
			error(403, 'Not allowed. You must be the owner of this organization.');
		}
		const [org] = await db
			.select({ stripeCustomerId: organization.stripeCustomerId })
			.from(organization)
			.where(eq(organization.id, orgId))
			.limit(1);
		expectedStripeCustomer = org?.stripeCustomerId ?? null;
	} else {
		expectedStripeCustomer = locals.user.stripeCustomerId ?? null;
	}

	// An account without a Stripe customer owns no subscription, so there is
	// nothing it may change. (Skipping the check in that case let any org owner
	// edit any subscription by id.)
	if (!expectedStripeCustomer) {
		error(403, 'Subscription does not belong to this account.');
	}

	const subscription = await stripeInstance.subscriptions.retrieve(subscriptionId, {
		expand: ['items.data.price.product']
	});

	if (subscription.customer !== expectedStripeCustomer) {
		error(403, 'Subscription does not belong to this account.');
	}

	const items = subscription.items.data;
	const slaItem = items.find((item) => isSlaProduct(item.price.product));
	const planItem = items.find((item) => currentPlanTier(item));
	// Anything else (a per-seat base fee) goes away.
	const otherItems = items.filter((item) => item !== slaItem && item !== planItem);

	let tier: PlanTier;
	let interval: BillingInterval;
	const itemUpdates: Stripe.SubscriptionUpdateParams.Item[] = [];

	if (priceId) {
		({ tier, interval } = await assertPlanPrice({ priceId, isOrg: Boolean(orgId) }));
		if (orgId) await assertOrgFitsPlan(orgId, tier);
		itemUpdates.push(
			planItem ? { id: planItem.id, price: priceId, quantity: 1 } : { price: priceId, quantity: 1 }
		);
	} else {
		// No new plan: only the SLA changes, and the plan keeps its price (which
		// may be a frozen amount that is no longer on sale).
		const keptTier = planItem && currentPlanTier(planItem);
		if (!orgId || !planItem || !keptTier) error(400, 'Invalid plan price.');
		// Still billed per seat (not migrated yet): keeping the plan item as it is
		// would drop the base fee but keep the seat quantity.
		if (otherItems.length || (planItem.quantity ?? 1) !== 1) {
			error(409, 'This plan is being moved to flat pricing. Please try again later.');
		}
		tier = keptTier;
		interval = planItem.price.recurring?.interval === 'year' ? 'year' : 'month';
	}

	// Left out of the request: the SLA stays if the plan still offers it.
	const withSla = typeof body.sla === 'boolean' ? body.sla : !!slaItem && tier === SLA_PLAN;
	const slaPrice = withSla ? await slaPriceFor(tier, interval) : null;
	itemUpdates.push(...otherItems.map((item) => ({ id: item.id, deleted: true })));
	if (slaPrice) {
		itemUpdates.push(
			slaItem ? { id: slaItem.id, price: slaPrice.id, quantity: 1 } : { price: slaPrice.id }
		);
	} else if (slaItem) {
		itemUpdates.push({ id: slaItem.id, deleted: true });
	}

	// A change of interval starts a new billing period now. Classic billing mode
	// invoices it at once, but flexible mode (the default for subscriptions created
	// since API version 2025-09-30.clover) would leave the proration pending until
	// the next renewal, a year away on a yearly plan. Invoice it now in both modes.
	// On the same interval, the difference is billed at the next renewal.
	const changesInterval = !!planItem && planItem.price.recurring?.interval !== interval;

	await stripeInstance.subscriptions.update(subscriptionId, {
		cancel_at_period_end: false,
		proration_behavior: changesInterval ? 'always_invoice' : 'create_prorations',
		items: itemUpdates
	});

	return json({ message: m.stout_zesty_gibbon_race() });
};
