import { error, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';

import { MembershipRole } from '#lib/data/enums.ts';
import { getAbsoluteLocalizedUrl } from '#lib/i18n.ts';
import { db } from '#lib/server/db/index.ts';
import { membership, organization } from '#lib/server/db/schema.ts';
import { getStripePortalUrl } from '#lib/server/stripe.ts';

import type { RequestHandler } from './$types';

const RETURN_PATHS: Record<string, string> = {
	profile: '/account/profile',
	pricing: '/pricing'
};

/**
 * Opens the Stripe billing portal: creates a portal session for the signed-in user's
 * own Stripe customer, or with `?org=<id>` for an organization they may bill
 * (owner or billing contact, as on the organization's billing page), and redirects there.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const user = locals.user;
	if (!user) return error(401, 'Sign in to manage billing.');

	const orgId = url.searchParams.get('org');
	let stripeCustomerId: string | null;
	let returnPath: string;

	if (orgId) {
		const [org] = await db
			.select({
				stripeCustomerId: organization.stripeCustomerId,
				billingOwnerId: organization.billingOwnerId,
				role: membership.role
			})
			.from(organization)
			.innerJoin(
				membership,
				and(eq(membership.organizationId, organization.id), eq(membership.userId, user.id))
			)
			.where(eq(organization.id, orgId));

		if (!org || (org.role !== MembershipRole.OWNER && org.billingOwnerId !== user.id)) {
			return error(403, 'Only org owners or the billing contact can manage billing.');
		}
		stripeCustomerId = org.stripeCustomerId;
		returnPath = `/account/org/${orgId}/billing`;
	} else {
		stripeCustomerId = user.stripeCustomerId;
		returnPath = RETURN_PATHS[url.searchParams.get('return') ?? ''] ?? RETURN_PATHS.profile;
	}

	if (!stripeCustomerId) return error(404, 'No billing account.');

	const { url: portalUrl } = await getStripePortalUrl(
		stripeCustomerId,
		getAbsoluteLocalizedUrl(url.origin, returnPath)
	);
	// The portal URL comes from the Stripe API, not from the request. Stripe can serve
	// it from a custom domain, so allow any external origin rather than a fixed list.
	return redirect(303, portalUrl, { external: true });
};
