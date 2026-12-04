import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';

import { TRIAL_PERIOD_DAYS } from '$lib/client/constants';
import { getBaseUrl } from '$lib/constants';
import { MembershipRole, TierOptions } from '$lib/data/enums';
import { getAbsoluteLocalizedUrl } from '$lib/i18n';
import { m } from '$lib/paraglide/messages.js';
import { db } from '$lib/server/db';
import { organization, user } from '$lib/server/db/schema';
import {
	getMembersByOrganizationId,
	getOrganizationsByUserId,
	getOrgBillingEmail
} from '$lib/server/organization';
import stripeInstance from '$lib/server/stripe';

import type { RequestEvent } from '../$types';

const PERSONAL_PLANS: string[] = [TierOptions.SECRET, TierOptions.TOP_SECRET];
const ORG_PLANS: string[] = [TierOptions.SECRET_SERVICE, TierOptions.TOP_SECRET_SERVICE];

const retrievePrice = async (priceId: unknown) => {
	if (typeof priceId !== 'string' || !priceId) return null;
	try {
		return await stripeInstance.prices.retrieve(priceId, { expand: ['product'] });
	} catch {
		return null;
	}
};

const isSubscribable = (price: Stripe.Price | null): price is Stripe.Price =>
	Boolean(price?.active && price.recurring?.usage_type === 'licensed');

const productIdOf = (price: Stripe.Price) =>
	typeof price.product === 'string' ? price.product : price.product.id;

/**
 * Checkout takes price ids from the client, so they are checked against the
 * catalog: an active, per-seat price of a plan sold in this context (personal
 * or organization) and, for org plans with a base fee, that plan's own base
 * fee. Otherwise a crafted request could buy an org plan as a single personal
 * seat, skip the base fee, or pick a retired price.
 */
const assertPlanPrices = async ({
	priceId,
	basePriceId,
	isOrg,
	requireBaseFee
}: {
	priceId: unknown;
	basePriceId: unknown;
	isOrg: boolean;
	requireBaseFee: boolean;
}) => {
	const seat = await retrievePrice(priceId);
	const plan = seat?.product;
	if (
		!isSubscribable(seat) ||
		seat.lookup_key?.includes('_base_') ||
		typeof plan !== 'object' ||
		plan.deleted ||
		!plan.active ||
		!(isOrg ? ORG_PLANS : PERSONAL_PLANS).includes(plan.name)
	) {
		error(400, 'Invalid plan price.');
	}

	if (!isOrg) return;

	// The base fee is a companion product named "<plan name> …" (see getActiveProducts).
	const { data: products } = await stripeInstance.products.list({ active: true, limit: 100 });
	const baseFeeProduct = products.find(
		(p) => p.id !== plan.id && !ORG_PLANS.includes(p.name) && p.name.startsWith(`${plan.name} `)
	);

	if (!baseFeeProduct) {
		if (basePriceId) error(400, 'Invalid base fee price.');
		return;
	}
	if (!basePriceId && !requireBaseFee) return;

	const base = await retrievePrice(basePriceId);
	if (!isSubscribable(base) || productIdOf(base) !== baseFeeProduct.id) {
		error(400, 'Invalid base fee price.');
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
	const { priceId, currency, orgId, basePriceId } = body;

	// Org plan checkout
	if (orgId) {
		const userOrgs = await getOrganizationsByUserId(locals.user.id);
		const userOrg = userOrgs.find((o) => o.id === orgId && o.role === MembershipRole.OWNER);
		if (!userOrg) {
			error(403, 'Not allowed. You must be the owner of this organization.');
		}

		await assertPlanPrices({ priceId, basePriceId, isOrg: true, requireBaseFee: true });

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

		const members = await getMembersByOrganizationId(orgId);
		const quantity = Math.max(members.length, 1);

		try {
			const params: Stripe.Checkout.SessionCreateParams = {
				locale: 'auto',
				mode: 'subscription',
				allow_promotion_codes: true,
				customer: stripeCustomerId,
				currency,
				line_items: [
					...(basePriceId ? [{ price: basePriceId, quantity: 1 }] : []),
					{ price: priceId, quantity }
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
	await assertPlanPrices({ priceId, basePriceId, isOrg: false, requireBaseFee: false });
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

export const PUT = async ({ locals, request }: RequestEvent) => {
	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	const body = await request.json();
	const { subscriptionId, priceId, orgId, basePriceId } = body;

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

	const subscription = await stripeInstance.subscriptions.retrieve(subscriptionId);

	if (subscription.customer !== expectedStripeCustomer) {
		error(403, 'Subscription does not belong to this account.');
	}
	const items = subscription.items.data;
	const seatItem = items.find((i) => !i.price.lookup_key?.includes('_base_')) ?? items[0];
	const baseItem = items.find((i) => i.price.lookup_key?.includes('_base_'));

	// A subscription with a base fee moves to the new plan's base fee with it.
	await assertPlanPrices({
		priceId,
		basePriceId,
		isOrg: Boolean(orgId),
		requireBaseFee: !!baseItem
	});

	await stripeInstance.subscriptions.update(subscriptionId, {
		cancel_at_period_end: false,
		proration_behavior: 'create_prorations',
		items: [
			{ id: seatItem.id, price: priceId },
			...(baseItem && basePriceId ? [{ id: baseItem.id, price: basePriceId }] : [])
		]
	});

	return json({ message: m.stout_zesty_gibbon_race() });
};
