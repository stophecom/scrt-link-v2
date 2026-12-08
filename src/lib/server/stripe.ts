import Stripe from 'stripe';

import { STRIPE_SECRET_KEY } from '$env/static/private';
import { TierOptions } from '$lib/data/enums';
import { getEnumFromString } from '$lib/typescript-helpers';

const stripeInstance = new Stripe(STRIPE_SECRET_KEY, {
	// https://github.com/stripe/stripe-node#configuration
	apiVersion: '2025-02-24.acacia'
});

type StripeCustomer = Awaited<ReturnType<typeof stripeInstance.customers.retrieve>>;

export type StripeCustomerWithSubscription = StripeCustomer & {
	subscriptions: Stripe.ApiList<Stripe.Subscription> | undefined;
};

export default stripeInstance;

/** The SLA add-on's product, marked by `bin/flat-pricing.js setup`. */
export const SLA_PRODUCT_METADATA = { addon: 'sla' } as const;

export const isSlaProduct = (product: Stripe.Product | Stripe.DeletedProduct | string) =>
	typeof product === 'object' &&
	!product.deleted &&
	product.metadata?.addon === SLA_PRODUCT_METADATA.addon;

const getCustomerWithSubscription = async (stripeCustomerId: string) =>
	(await stripeInstance.customers.retrieve(stripeCustomerId, {
		expand: ['subscriptions']
	})) as StripeCustomerWithSubscription;

export const getActiveSubscription = async (stripeCustomerId: string) => {
	const stripeCustomer = await getCustomerWithSubscription(stripeCustomerId);
	// We check if a user has a subscription.
	// We assume a customer only ever has one "active" subscription
	// An "active" subscription might have been canceled.
	// In this case the status remains "active" until "cancel_at" date is reached.
	// We consider "trialing" as "active" for our purposes

	let activeSubscriptions;
	if (stripeCustomer.subscriptions?.data.length) {
		activeSubscriptions = stripeCustomer.subscriptions.data.find(
			(el) => el.status === 'active' || el.status === 'trialing'
		);
	}

	return activeSubscriptions || null;
};

/** The subscription a billing page shows: the live one, or else one whose
 *  payment failed (`past_due`, `unpaid`), so the customer can still reach the
 *  portal and pay the open invoice. Checkout refuses a new plan while one is
 *  unpaid and sends the customer here. Not for granting access: use
 *  getActiveSubscription for that. */
export const getBillingSubscription = async (stripeCustomerId: string) => {
	const stripeCustomer = await getCustomerWithSubscription(stripeCustomerId);
	const subscriptions = stripeCustomer.subscriptions?.data ?? [];
	return (
		subscriptions.find((sub) => sub.status === 'active' || sub.status === 'trialing') ??
		subscriptions.find((sub) => sub.status === 'past_due' || sub.status === 'unpaid') ??
		null
	);
};

/** Maps a subscription to a TierOptions by finding the first item whose product
 *  name matches a known tier (skips companion "...Base fee" products).
 *  Falls back to CONFIDENTIAL when nothing maps. */
export const deriveTierFromSubscription = async (
	subscription: Stripe.Subscription
): Promise<TierOptions> => {
	for (const item of subscription.items.data) {
		const productId = item.plan.product;
		if (typeof productId !== 'string') continue;
		const product = await stripeInstance.products.retrieve(productId);
		const tier = getEnumFromString(TierOptions, product.name);
		if (tier) return tier;
	}
	return TierOptions.CONFIDENTIAL;
};

/** Retrieves a completed checkout session with its subscription expanded. */
export const getCheckoutSession = async (sessionId: string) =>
	(await stripeInstance.checkout.sessions.retrieve(sessionId, {
		expand: ['subscription']
	})) as Stripe.Checkout.Session & { subscription: Stripe.Subscription | null };

export const getStripePortalUrl = async (stripeCustomerId: string, returnUrl: string) =>
	await stripeInstance.billingPortal.sessions.create({
		customer: stripeCustomerId,
		return_url: returnUrl,
		locale: 'auto'
	});

export const getOrgInvoices = async (stripeCustomerId: string) => {
	const { data } = await stripeInstance.invoices.list({
		customer: stripeCustomerId,
		limit: 12
	});
	return data;
};

/** Ends a subscription right away, for an account or organization being
 *  deleted. Nothing is charged: a trial ends unbilled, and no final invoice or
 *  proration is created. (Ending the trial instead, with `trial_end: 'now'`,
 *  would bill a full period at once.) Regular cancellations go through the
 *  Stripe customer portal, where a trial still converts unless cancelled. */
export const cancelSubscription = async (subscriptionId: string) =>
	await stripeInstance.subscriptions.cancel(subscriptionId);

export type OrgSubscriptionStats = {
	planName: TierOptions;
	/** Whether the subscription includes the Support & Availability SLA add-on. */
	hasSla: boolean;
	unitAmountCents: number;
	interval: 'month' | 'year';
	currency: string;
	/** Total cost normalized to a monthly equivalent (cents). */
	monthlyAmountCents: number;
};

/** Returns plan name and billing stats for an org subscription.
 *  Iterates items to find the plan product and the SLA add-on; sums all items for the
 *  total monthly cost. */
export const getOrgSubscriptionStats = async (
	subscription: Stripe.Subscription
): Promise<OrgSubscriptionStats> => {
	let planName = TierOptions.CONFIDENTIAL;
	let hasSla = false;
	let unitAmountCents = 0;
	let interval: 'month' | 'year' = 'month';
	let currency = 'usd';
	let monthlyAmountCents = 0;

	for (const item of subscription.items.data) {
		const productId = item.plan.product;
		if (typeof productId !== 'string') continue;
		const product = await stripeInstance.products.retrieve(productId);
		const amount = item.plan.amount ?? 0;
		const qty = item.quantity ?? 1;
		const itemInterval = (item.plan.interval ?? 'month') as 'month' | 'year';
		monthlyAmountCents += (itemInterval === 'year' ? amount / 12 : amount) * qty;

		if (isSlaProduct(product)) hasSla = true;

		const tier = getEnumFromString(TierOptions, product.name);
		if (tier) {
			planName = tier;
			unitAmountCents = amount;
			interval = itemInterval;
			currency = item.plan.currency;
		}
	}

	return { planName, hasSla, unitAmountCents, interval, currency, monthlyAmountCents };
};

/** @deprecated Use getOrgSubscriptionStats instead. */
export const getSubscriptionPlanName = async (
	subscription: Stripe.Subscription
): Promise<TierOptions> => {
	const { planName } = await getOrgSubscriptionStats(subscription);
	return planName;
};
