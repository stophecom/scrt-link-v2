import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { personalApiKeyOwner } from '#lib/server/api-key-owners.ts';
import { createAPIToken, revokeAPIToken } from '#lib/server/form/actions.ts';
import { apiKeyFormValidator } from '#lib/server/form/validators.ts';
import { getOrganizationsByUserId } from '#lib/server/organization.ts';
import { PERSONAL_API_KEY_OWNER } from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

// The user's personal keys. Organization keys are managed in each organization's
// API Keys tab (/account/org/[orgId]/api).
export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const [owner, organizations] = await Promise.all([
		personalApiKeyOwner(user.id, locals.effectiveTier),
		getOrganizationsByUserId(user.id)
	]);

	return {
		user,
		owner,
		// Where this user's organization keys live, to point there.
		managedOrganizations: organizations
			.filter((org) => org.role === MembershipRole.OWNER || org.role === MembershipRole.ADMIN)
			.map(({ id, name }) => ({ id, name })),
		apiKeyForm: await apiKeyFormValidator(PERSONAL_API_KEY_OWNER),
		pageTitle: m.super_funny_jackal_pause()
	};
};

export const actions: Actions = {
	createAPIToken,
	revokeAPIToken
};
