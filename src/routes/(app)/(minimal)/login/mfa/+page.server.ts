import { redirectLocalized } from '$lib/i18n';
import { m } from '$lib/paraglide/messages.js';
import { cancelMfa, verifyMfa } from '$lib/server/form/mfa-actions';
import { getMfaChallenge } from '$lib/server/mfa';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	if (event.locals.user) {
		return redirectLocalized(307, '/account/secrets');
	}
	// Only a sign-in that passed its first factor gets here.
	if (!(await getMfaChallenge(event))) {
		return redirectLocalized(307, '/login');
	}
	return { pageTitle: m.mfa_challenge_title() };
};

export const actions: Actions = {
	verifyMfa,
	cancelMfa
};
