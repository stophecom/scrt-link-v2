// Read-only helpers for Stripe Subscription objects that both the server and
// the browser use (billing cards render subscriptions passed from `load`).
// Type-only import: nothing from the Stripe SDK ends up in the client bundle.

import type Stripe from 'stripe';

/**
 * When the subscription next renews, as a Unix timestamp in seconds, or null
 * if it has no items. Since API version 2025-03-31.basil the billing period
 * lives on each subscription item, not on the subscription, and items may
 * renew on different dates: the next renewal is the earliest period end.
 */
export const getNextRenewal = (subscription: Pick<Stripe.Subscription, 'items'>) => {
	const ends = subscription.items.data.map((item) => item.current_period_end);
	return ends.length ? Math.min(...ends) : null;
};
