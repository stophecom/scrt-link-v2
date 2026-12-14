import { redirectLocalized } from '#lib/i18n.ts';
import { resetPassword } from '#lib/server/form/actions.ts';
import { emailFormValidator } from '#lib/server/form/validators.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	if (event.locals.user) {
		return redirectLocalized(307, '/account/secrets');
	}
	return {
		resetPasswordForm: await emailFormValidator()
	};
};

export const actions: Actions = {
	resetPassword: resetPassword
};
