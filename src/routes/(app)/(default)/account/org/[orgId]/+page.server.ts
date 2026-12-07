import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { MembershipRole } from '$lib/data/enums';
import { redirectLocalized } from '$lib/i18n';
import {
	addMemberToOrganization,
	deleteOrganization,
	editOrganization,
	manageOrganizationMember,
	removeOrganizationMember
} from '$lib/server/form/actions';
import { getMembersAndInvitesByOrganization } from '$lib/server/organization';
import { getBillingSubscription } from '$lib/server/stripe';
import {
	deleteOrganizationSchema,
	inviteOrganizationMemberFormSchema,
	manageOrganizationMemberFormSchema,
	organizationFormSchema
} from '$lib/validators/formSchemas';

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
		deleteOrganizationForm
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
		superValidate({ organizationId: org.id }, zod4(deleteOrganizationSchema()), { errors: false })
	]);

	return {
		user,
		orgWithMembers: { ...org, members: membersAndInvites },
		orgSubscription,
		organizationForm,
		inviteOrganizationMemberForm,
		manageOrganizationMemberForm,
		deleteOrganizationForm,
		pageTitle: org.name
	};
};

export const actions: Actions = {
	deleteOrganization,
	editOrganization,
	addMemberToOrganization,
	manageOrganizationMember,
	removeOrganizationMember
};
