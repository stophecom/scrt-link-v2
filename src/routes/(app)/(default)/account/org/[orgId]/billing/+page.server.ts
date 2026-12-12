import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { billingPortalHref } from '#lib/billing-portal.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { membership, user } from '#lib/server/db/schema.ts';
import { updateOrganizationBillingOwner } from '#lib/server/form/actions.ts';
import { getOrgMemberUsage } from '#lib/server/organization.ts';
import {
	getBillingSubscription,
	getOrgInvoices,
	getOrgSubscriptionStats
} from '#lib/server/stripe.ts';
import { updateBillingOwnerSchema } from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const user_ = locals.user;
	if (!user_) return redirectLocalized(307, '/signup');

	const { org, isOrgOwner } = await parent();

	// Billing page is owner-only (or the designated billing contact).
	const isBillingOwner = org.billingOwnerId === user_.id;
	if (!isOrgOwner && !isBillingOwner) {
		return error(403, 'Only org owners or the billing contact can view billing.');
	}

	// Includes a past_due/unpaid subscription, so billing can offer the portal.
	const orgSubscription = org.stripeCustomerId
		? await getBillingSubscription(org.stripeCustomerId)
		: null;

	let invoices: import('stripe').Stripe.Invoice[] = [];
	let stripePortalUrl: string | null = null;
	let planName: string | null = null;
	let hasSla = false;
	let monthlyAmountCents = 0;
	let currency = 'usd';

	const memberUsage = await getOrgMemberUsage(org.id);

	if (org.stripeCustomerId && orgSubscription) {
		const [invoicesResult, stats] = await Promise.all([
			getOrgInvoices(org.stripeCustomerId),
			getOrgSubscriptionStats(orgSubscription)
		]);
		invoices = invoicesResult;
		stripePortalUrl = billingPortalHref({ orgId: org.id });
		planName = stats.planName;
		hasSla = stats.hasSla;
		monthlyAmountCents = stats.monthlyAmountCents;
		currency = stats.currency;
	}

	// Load owners only so the billing contact dropdown is restricted to owners.
	const members = isOrgOwner
		? await db
				.select({ userId: user.id, name: user.name, email: user.email })
				.from(membership)
				.innerJoin(user, eq(membership.userId, user.id))
				.where(
					and(eq(membership.organizationId, org.id), eq(membership.role, MembershipRole.OWNER))
				)
		: [];

	// If the stored billingOwnerId is no longer an owner (legacy), default to ''.
	const validBillingOwnerId =
		org.billingOwnerId && members.some((m) => m.userId === org.billingOwnerId)
			? org.billingOwnerId
			: '';

	const updateBillingOwnerForm = await superValidate(
		{ organizationId: org.id, billingOwnerId: validBillingOwnerId },
		zod4(updateBillingOwnerSchema()),
		{ errors: false }
	);

	return {
		orgSubscription,
		invoices,
		stripePortalUrl,
		planName,
		hasSla,
		memberCount: memberUsage.total,
		memberLimit: memberUsage.limit,
		monthlyAmountCents,
		currency,
		members,
		isOrgOwner,
		updateBillingOwnerForm,
		pageTitle: m.misty_teal_hawk_glow()
	};
};

export const actions: Actions = { updateOrganizationBillingOwner };
