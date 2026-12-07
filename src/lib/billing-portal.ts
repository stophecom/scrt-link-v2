/** Where the Stripe billing portal sends the customer back to. */
export type BillingPortalReturn = 'profile' | 'pricing';

/**
 * The app's link to the Stripe billing portal. The portal session is created only when
 * the link is followed (see account/billing-portal/+server.ts): creating one takes a
 * Stripe API call, too slow to make on every view of a page that shows the link.
 */
export const billingPortalHref = (
	options: { orgId: string } | { returnTo: BillingPortalReturn }
) => {
	const params = new URLSearchParams(
		'orgId' in options ? { org: options.orgId } : { return: options.returnTo }
	);
	return `/account/billing-portal?${params}`;
};
