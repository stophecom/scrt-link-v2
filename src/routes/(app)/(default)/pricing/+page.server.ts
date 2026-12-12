import { error } from '@sveltejs/kit';
import { type Stripe } from 'stripe';

import { billingPortalHref } from '#lib/billing-portal.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { getOrganizationsByUserId } from '#lib/server/organization.ts';
import { getPlans, type Plan } from '#lib/server/plans.ts';
import { getActiveSubscription } from '#lib/server/stripe.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const stripeCustomerId = locals.user?.stripeCustomerId;

	let subscription: Stripe.Subscription | null = null;
	let stripePortalUrl: string | null = null;
	let orgSubscription: Stripe.Subscription | null = null;
	let plans: Plan[] | null = null;
	let orgId: string | null = null;
	let orgName: string | null = null;
	try {
		// Plans (Stripe, cached), the personal subscription (Stripe) and the user's
		// organizations (database) don't depend on each other: fetch them at the same time.
		const fetchPersonalSubscription = async () => {
			if (!stripeCustomerId) return;
			subscription = await getActiveSubscription(stripeCustomerId);

			if (subscription) {
				stripePortalUrl = billingPortalHref({ returnTo: 'pricing' });
			}
		};

		const fetchOrgSubscription = async () => {
			if (!locals.user) return;
			// Uses first org only — multi-org pricing page is not yet supported.
			// We choose first org, where user is OWNER.
			const orgs = await getOrganizationsByUserId(locals.user.id);
			const ownerOrg = orgs.find((org) => org.role === MembershipRole.OWNER);

			if (ownerOrg) {
				orgId = ownerOrg.id;
				orgName = ownerOrg.name;
				if (ownerOrg.stripeCustomerId) {
					orgSubscription = await getActiveSubscription(ownerOrg.stripeCustomerId);
				}
			}
		};

		[plans] = await Promise.all([getPlans(), fetchPersonalSubscription(), fetchOrgSubscription()]);
	} catch (e) {
		console.error(e);
		error(404, `Pricing page currently not available.`);
	}

	return {
		plans,
		subscription,
		stripePortalUrl,
		orgSubscription,
		orgId,
		orgName,
		isPersistentHeader: true
	};
};
