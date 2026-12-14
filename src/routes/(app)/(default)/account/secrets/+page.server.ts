import { SECRETS_DEPENDENCY } from '#lib/data/dependencies.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { postSecret } from '#lib/server/form/actions.ts';
import { secretFormValidator } from '#lib/server/form/validators.ts';
import { fetchSecrets } from '#lib/server/secrets.ts';

import { actions as secretActions } from '../../+page.server';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	// Deleting a secret reloads just this list: invalidate(SECRETS_DEPENDENCY).
	depends(SECRETS_DEPENDENCY);

	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const secrets = await fetchSecrets({
		userId: user.id,
		whiteLabelSiteId: locals.whiteLabelSite?.id
	});
	const secretForm = await secretFormValidator();

	return {
		user,
		secrets,
		secretForm,
		pageTitle: m.free_nimble_whale_fry()
	};
};

export const actions: Actions = {
	...secretActions,
	postSecret: postSecret
};
