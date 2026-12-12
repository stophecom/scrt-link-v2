import { redirectLocalized } from '#lib/i18n.ts';
import { getEmailVerificationCookie } from '#lib/server/cookies.ts';
import { loginWithPassword } from '#lib/server/form/actions.ts';
import { loginPasswordFormValidator } from '#lib/server/form/validators.ts';
import { getMfaChallenge } from '#lib/server/mfa.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const email = getEmailVerificationCookie(event) || '';

	if (event.locals.user) {
		return redirectLocalized(307, '/account/secrets');
	}

	// The password was accepted and the second factor is pending (this load also re-runs
	// right after the sign-in action, when the email cookie is already gone).
	if (!email && (await getMfaChallenge(event))) {
		return redirectLocalized(303, '/login/mfa');
	}

	// No email from cookie
	if (!email) {
		return redirectLocalized(307, '/signup');
	}

	return {
		passwordForm: await loginPasswordFormValidator({ email })
	};
};

export const actions: Actions = {
	loginWithPassword: loginWithPassword
};
