import type { Actions } from '@sveltejs/kit';

import { postSecretRequest } from '#lib/server/form/actions.ts';
import { secretRequestFormValidator } from '#lib/server/form/validators.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	return {
		isSignedIn: !!locals.user,
		secretRequestForm: await secretRequestFormValidator()
	};
};

export const actions: Actions = {
	postSecretRequest
};
