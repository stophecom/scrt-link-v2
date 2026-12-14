import { redirectLocalized } from '#lib/i18n.ts';
import { signupWithEmail } from '#lib/server/form/actions.ts';
import { emailFormValidator } from '#lib/server/form/validators.ts';

// import { userInsertSchema } from '#lib/server/db/schema.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	if (event.locals.user) {
		return redirectLocalized(307, '/account/secrets');
	}
	return {
		signupForm: await emailFormValidator()
	};
};

export const actions: Actions = {
	signupWithEmail: signupWithEmail
};
