import { redirectLocalized } from '#lib/i18n.ts';
import { getEmailVerificationCookie } from '#lib/server/cookies.ts';
import {
	resendEmailVerificationCode,
	verifyEmailVerificationCode
} from '#lib/server/form/actions.ts';
import {
	emailVerificationFormValidator,
	resendEmailVerificationFormValidator
} from '#lib/server/form/validators.ts';

import type { Actions, RequestEvent } from './$types';

export async function load(event: RequestEvent) {
	const email = getEmailVerificationCookie(event);

	// Already logged in
	if (event.locals.user) {
		return redirectLocalized(307, '/account/secrets');
	}

	// No email from cookie
	if (!email) {
		return redirectLocalized(307, '/signup');
	}

	const defaultValues = {
		email
	};

	return {
		verificationForm: await emailVerificationFormValidator(defaultValues),
		resendForm: await resendEmailVerificationFormValidator(defaultValues)
	};
}

export const actions: Actions = {
	verifyEmailVerificationCode: verifyEmailVerificationCode,
	resend: resendEmailVerificationCode
};
