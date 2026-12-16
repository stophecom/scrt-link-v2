import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { fail, message, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { planOwnedOrganizationsForAccountDeletion } from '#lib/server/account-deletion.ts';
import { getOrganizationIdsForMember } from '#lib/server/audit.ts';
import * as auth from '#lib/server/auth.ts';
import { deleteContact, syncOrganizationMembers } from '#lib/server/crm.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, organization, user as userSchema } from '#lib/server/db/schema.ts';
import { getOwnedOrganizationStates } from '#lib/server/organization.ts';
import { cancelSubscription, getActiveSubscription } from '#lib/server/stripe.ts';
import { deleteAccountSchema } from '#lib/validators/formSchemas.ts';

import type { Actions, RequestEvent } from './$types';

export async function load(event: RequestEvent) {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	return {
		user: event.locals.user,
		accountDeletionForm: await superValidate(zod4(deleteAccountSchema()))
	};
}

export const actions: Actions = {
	deleteAccount: deleteAccount
};

/** Cancels the active subscription of a Stripe customer, if there is one. */
async function cancelActiveSubscription(stripeCustomerId: string) {
	const subscription = await getActiveSubscription(stripeCustomerId);
	if (subscription?.id) {
		await cancelSubscription(subscription.id);
	}
}

async function deleteAccount(event: RequestEvent) {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	if (!event.locals.session) {
		return fail(401);
	}

	const accountDeletionForm = await superValidate(event.request, zod4(deleteAccountSchema()));

	if (!accountDeletionForm.valid) {
		return fail(400, { accountDeletionForm });
	}

	const { confirm } = accountDeletionForm.data;

	if (!confirm) {
		return redirectLocalized(303, '/farewell');
	}

	// Organizations are not owned by the user record: deleting the account only
	// cascades the membership. An organization the user solely owns would keep
	// its own Stripe subscription running with nobody left to cancel it.
	const { blocked, orphaned } = planOwnedOrganizationsForAccountDeletion(
		await getOwnedOrganizationStates(event.locals.user.id)
	);

	if (blocked.length) {
		return message(
			accountDeletionForm,
			{
				status: 'error',
				title: m.east_ago_hedgehog_pause(),
				description: m.patchy_equal_myna_affirm()
			},
			{ status: 400 }
		);
	}

	try {
		// Cancel subscription if necessary
		if (event.locals.user.stripeCustomerId) {
			await cancelActiveSubscription(event.locals.user.stripeCustomerId);
		}

		// Organizations the user solely owns and is the only member of go away
		// with the account, including their billing.
		for (const org of orphaned) {
			if (org.stripeCustomerId) {
				await cancelActiveSubscription(org.stripeCustomerId);
			}
			await db.delete(organization).where(eq(organization.id, org.id));
		}

		// Organizations that outlive the account lose a seat: re-sync their members after.
		// (The orphaned ones were deleted above.)
		const remainingOrganizationIds = await getOrganizationIdsForMember(event.locals.user.id);

		const userId = event.locals.user.id;
		await db.transaction(async (tx) => {
			// Personal keys go with the account. Organization keys it created stay: they
			// belong to the organization (api_key.user_id is set to null).
			await tx.delete(apiKey).where(and(eq(apiKey.userId, userId), isNull(apiKey.organizationId)));
			await tx.delete(userSchema).where(eq(userSchema.id, userId));
		});
		// GDPR: the marketing contact goes with the account.
		await deleteContact(event.locals.user.email);
		for (const organizationId of remainingOrganizationIds) {
			await syncOrganizationMembers(organizationId);
		}
		await auth.invalidateSession(event.locals.session.id);
		auth.deleteSessionTokenCookie(event);
	} catch (e) {
		console.error(e);
		error(500, 'Failed to delete account.');
	}

	return redirectLocalized(303, '/farewell');
}
