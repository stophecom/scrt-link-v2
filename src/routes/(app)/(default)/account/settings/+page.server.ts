import { redirectLocalized } from '$lib/i18n';
import { m } from '$lib/paraglide/messages.js';
import { saveSettings, saveTheme, setMarketingOptIn } from '$lib/server/form/actions';
import {
	marketingFormValidator,
	settingsFormValidator,
	themeFormValidator
} from '$lib/server/form/validators';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	return {
		user,
		themeForm: await themeFormValidator(user),
		settingsForm: await settingsFormValidator(user),
		marketingForm: await marketingFormValidator(user),
		pageTitle: m.nimble_quick_bird_sew()
	};
};

export const actions: Actions = {
	saveTheme: saveTheme,
	saveSettings: saveSettings,
	setMarketingOptIn
};
