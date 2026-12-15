import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import {
	addMemberToOrganization,
	deleteOrganization,
	editOrganization,
	manageOrganizationMember,
	removeOrganizationMember
} from '#lib/server/form/actions.ts';
import { setOrganizationAllowAgentAccess } from '#lib/server/form/agent-actions.ts';
import { setOrganizationRequireMfa } from '#lib/server/form/mfa-actions.ts';
import { getOrganizationMfaOverview } from '#lib/server/mfa.ts';
import { getMembersAndInvitesByOrganization } from '#lib/server/organization.ts';
import { getBillingSubscription } from '#lib/server/stripe.ts';
import {
	deleteOrganizationSchema,
	inviteOrganizationMemberFormSchema,
	manageOrganizationMemberFormSchema,
	organizationFormSchema
} from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const user = locals.user;
	if (!user) return redirectLocalized(307, '/signup');

	const { org, isOrgOwner, isOrgAdmin } = await parent();

	const [
		orgSubscription,
		membersAndInvites,
		organizationForm,
		inviteOrganizationMemberForm,
		manageOrganizationMemberForm,
		deleteOrganizationForm,
		mfaMembers
	] = await Promise.all([
		// Only owners and admins see the subscription (the seat count in the members card).
		(isOrgOwner || isOrgAdmin) && org.stripeCustomerId
			? getBillingSubscription(org.stripeCustomerId)
			: null,
		getMembersAndInvitesByOrganization(org.id),
		superValidate({ organizationId: org.id, name: org.name }, zod4(organizationFormSchema()), {
			errors: false
		}),
		superValidate(zod4(inviteOrganizationMemberFormSchema()), { errors: false }),
		superValidate({ role: MembershipRole.MEMBER }, zod4(manageOrganizationMemberFormSchema()), {
			errors: false
		}),
		superValidate({ organizationId: org.id }, zod4(deleteOrganizationSchema()), { errors: false }),
		// Who has two-factor authentication on: for owners and admins, who can require it.
		isOrgOwner || isOrgAdmin ? getOrganizationMfaOverview(org.id) : null
	]);

	return {
		user,
		orgWithMembers: { ...org, members: membersAndInvites },
		orgSubscription,
		organizationForm,
		inviteOrganizationMemberForm,
		manageOrganizationMemberForm,
		deleteOrganizationForm,
		mfa: mfaMembers ? { requireMfa: org.requireMfa, members: mfaMembers } : null,
		// Owners and admins decide whether members may connect AI agents.
		agents: isOrgOwner || isOrgAdmin ? { allowAgentAccess: org.allowAgentAccess } : null,
		pageTitle: org.name
	};
};

export const actions: Actions = {
	deleteOrganization,
	editOrganization,
	addMemberToOrganization,
	manageOrganizationMember,
	removeOrganizationMember,
	setOrganizationRequireMfa,
	setOrganizationAllowAgentAccess
};
