import { redirectLocalized } from '$lib/i18n';
import { logout, saveUser } from '$lib/server/form/actions';
import {
	confirmMfaSetup,
	disableMfa,
	regenerateMfaBackupCodes,
	startMfaSetup
} from '$lib/server/form/mfa-actions';
import { userFormValidator } from '$lib/server/form/validators';
import { getMfaStatus, getOrganizationsRequiringMfa } from '$lib/server/mfa';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const [userForm, mfaStatus, mfaRequiredBy] = await Promise.all([
		userFormValidator(user),
		getMfaStatus(user.id),
		getOrganizationsRequiringMfa(user.id)
	]);

	return { user, userForm, mfaStatus, mfaRequiredBy };
};

export const actions: Actions = {
	saveUser,
	logout,
	startMfaSetup,
	confirmMfaSetup,
	disableMfa,
	regenerateMfaBackupCodes
};
