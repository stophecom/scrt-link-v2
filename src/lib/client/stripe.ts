// Stripe Checkout on the client (browser). The server creates the Checkout
// Session (`/api/v1/plans/checkout`); the browser only navigates to it, so
// Stripe.js is not loaded at all.

import type Stripe from 'stripe';

/**
 * Sends the browser to a Stripe-hosted Checkout Session.
 * Replaces Stripe.js `redirectToCheckout`, which Stripe removed in the Clover
 * release (@stripe/stripe-js v8): the session's own `url` is the supported way.
 */
export const redirectToCheckout = (session: Pick<Stripe.Checkout.Session, 'url'>) => {
	if (!session.url) {
		// Only hosted-mode sessions have a URL; ours are always hosted.
		throw new Error(`Couldn't open Stripe Checkout.`);
	}
	window.location.assign(session.url);
};
