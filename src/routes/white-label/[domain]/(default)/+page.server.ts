import { error } from '@sveltejs/kit';

import { redirectLocalized } from '#lib/i18n.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { postSecret } from '#lib/server/form/actions.ts';
import { secretFormValidator } from '#lib/server/form/validators.ts';
import type { LocalizedWhiteLabelMessage } from '#lib/types.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const locale = getLocale();

	const whiteLabel = locals.whiteLabelSite;
	if (!whiteLabel) {
		throw error(404, 'Site not found.');
	}

	// If site is private, force login
	if (whiteLabel.private && !locals.user) {
		return redirectLocalized(307, '/login');
	}

	return {
		secretForm: await secretFormValidator(),
		title: (whiteLabel?.messages as LocalizedWhiteLabelMessage)?.[locale]?.title || '',
		lead: (whiteLabel?.messages as LocalizedWhiteLabelMessage)?.[locale]?.lead || '',
		description: (whiteLabel?.messages as LocalizedWhiteLabelMessage)?.[locale]?.description || '',
		imprint: (whiteLabel?.messages as LocalizedWhiteLabelMessage)?.[locale]?.imprint || '',
		enabledSecretTypes: whiteLabel.enabledSecretTypes
	};
};

export const actions: Actions = {
	postSecret: postSecret
};
