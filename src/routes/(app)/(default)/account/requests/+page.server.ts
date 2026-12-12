import { type Actions, fail } from '@sveltejs/kit';

import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { signedInAudit } from '#lib/server/audit.ts';
import { postSecretRequest } from '#lib/server/form/actions.ts';
import { secretRequestFormValidator } from '#lib/server/form/validators.ts';
import {
	countUnreadResponses,
	deleteSecretRequest,
	fetchUserRequests
} from '#lib/server/secret-requests.ts';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	depends('app:requests');
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const [requests, unreadCount] = await Promise.all([
		fetchUserRequests(user.id),
		countUnreadResponses(user.id)
	]);

	return {
		user,
		requests,
		unreadCount,
		secretRequestForm: await secretRequestFormValidator(),
		pageTitle: m.calm_proud_ibis_list()
	};
};

export const actions: Actions = {
	postSecretRequest,
	deleteRequest: async (event) => {
		const { request, locals } = event;
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Unauthorized' });
		}

		const formData = await request.formData();
		const requestId = formData.get('requestId');

		if (!requestId || typeof requestId !== 'string') {
			return fail(400, { error: 'Missing request ID' });
		}

		const result = await deleteSecretRequest(requestId, user.id, signedInAudit(event));
		if (!result) {
			return fail(404, { error: 'Request not found' });
		}

		return { success: true };
	}
};
