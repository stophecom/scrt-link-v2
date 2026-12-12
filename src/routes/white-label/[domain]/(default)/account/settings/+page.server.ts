import { redirectLocalized } from '#lib/i18n.ts';
import { logout, saveUser } from '#lib/server/form/actions.ts';
import {
	confirmMfaSetup,
	disableMfa,
	regenerateMfaBackupCodes,
	startMfaSetup
} from '#lib/server/form/mfa-actions.ts';
import { userFormValidator } from '#lib/server/form/validators.ts';
import { getMfaStatus, getOrganizationsRequiringMfa } from '#lib/server/mfa.ts';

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
