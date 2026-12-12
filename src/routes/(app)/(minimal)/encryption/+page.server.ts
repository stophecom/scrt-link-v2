import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { redirectLocalized } from '#lib/i18n.ts';
import { setupEncryptionKeys, verifyCurrentPassword } from '#lib/server/form/actions.ts';
import { getUserEncryptionKeyStore } from '#lib/server/user.ts';
import { passwordFormSchema } from '#lib/validators/formSchemas.ts';

import type { Actions, RequestEvent } from './$types';

export async function load(event: RequestEvent) {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	// Load keyStore when encryption is enabled (needed for unlock step)
	const keyStore = user.encryptionEnabled ? await getUserEncryptionKeyStore(user.id) : null;

	return {
		user,
		encryptionEnabled: user.encryptionEnabled ?? false,
		keyStore,
		passwordForm: await superValidate(zod4(passwordFormSchema()), { id: 'password-form' })
	};
}

export const actions: Actions = {
	verifyCurrentPassword,
	setupEncryptionKeys
};
