import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAPIToken, revokeAPIToken } from '#lib/server/form/actions.ts';
import { apiKeyFormValidator } from '#lib/server/form/validators.ts';
import { getActiveApiKeys } from '#lib/server/user.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const apiKeys = await getActiveApiKeys(user.id);

	return {
		user,
		apiKeys,
		apiKeyForm: await apiKeyFormValidator(),
		pageTitle: m.super_funny_jackal_pause()
	};
};

export const actions: Actions = {
	createAPIToken: createAPIToken,
	revokeAPIToken: revokeAPIToken
};
