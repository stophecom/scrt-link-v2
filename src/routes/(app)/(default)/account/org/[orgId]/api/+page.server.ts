import { error } from '@sveltejs/kit';

import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { organizationApiKeyOwner } from '#lib/server/api-key-owners.ts';
import { createAPIToken, revokeAPIToken } from '#lib/server/form/actions.ts';
import { apiKeyFormValidator } from '#lib/server/form/validators.ts';

import type { Actions, PageServerLoad } from './$types';

// The organization's keys: for its integrations, on its plan and its white-label domain.
// Owners and admins manage them; the actions check the role again.
export const load: PageServerLoad = async ({ locals, parent }) => {
	if (!locals.user) return redirectLocalized(307, '/signup');

	const { org, isOrgOwner, isOrgAdmin } = await parent();
	if (!isOrgOwner && !isOrgAdmin) {
		return error(403, 'Only org owners and admins can manage API keys.');
	}

	return {
		owner: await organizationApiKeyOwner(
			org,
			isOrgOwner ? MembershipRole.OWNER : MembershipRole.ADMIN
		),
		apiKeyForm: await apiKeyFormValidator(org.id),
		pageTitle: m.super_funny_jackal_pause()
	};
};

export const actions: Actions = {
	createAPIToken,
	revokeAPIToken
};
