import { type Actions, error, fail } from '@sveltejs/kit';

import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { signedInAudit } from '#lib/server/audit.ts';
import {
	deleteSecretRequest,
	getRequestById,
	markRequestViewed
} from '#lib/server/secret-requests.ts';

import type { PageServerLoad, RequestEvent } from './$types';

const assertFeatureEnabled = (event: Pick<RequestEvent, 'locals'>) => {
	if (!event.locals.whiteLabelSite?.enableSecretRequests) {
		error(404, 'Not found.');
	}
};

export const load: PageServerLoad = async (event) => {
	assertFeatureEnabled(event);

	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const request = await getRequestById(event.params.id, user.id);

	if (!request) {
		error(404, 'Request not found.');
	}

	// An agent kept this request's private key: the browser has nothing to decrypt with.
	if (!request.encryptedPrivateKey) {
		error(400, 'This request was made by an AI agent. Only that agent can read the answer.');
	}

	if (
		(!request.encryptedResponseContent && !request.encryptedResponseFile) ||
		!request.wrappedResponseKey
	) {
		error(400, 'No response has been submitted yet.');
	}

	return {
		request: {
			id: request.id,
			requestIdHash: request.requestIdHash,
			encryptedPrivateKey: request.encryptedPrivateKey,
			encryptedResponseContent: request.encryptedResponseContent,
			wrappedResponseKey: request.wrappedResponseKey,
			encryptedResponseMeta: request.encryptedResponseMeta,
			encryptedResponseFile: request.encryptedResponseFile,
			respondedAt: request.respondedAt,
			createdAt: request.createdAt
		},
		pageTitle: m.keen_bright_fox_peek()
	};
};

export const actions: Actions = {
	// See the non-white-label route: marking as viewed in `load` would be triggered by
	// link preloading (hover) instead of by the user opening the response.
	markViewed: async (event) => {
		assertFeatureEnabled(event);

		const user = event.locals.user;
		if (!user) {
			return fail(401, { error: 'Unauthorized' });
		}

		if (!event.params.id) {
			return fail(400, { error: 'Missing request ID' });
		}

		await markRequestViewed(event.params.id, user.id, signedInAudit(event));

		return { success: true };
	},

	deleteRequest: async (event) => {
		assertFeatureEnabled(event);

		const user = event.locals.user;
		if (!user) {
			return fail(401, { error: 'Unauthorized' });
		}

		if (!event.params.id) {
			return fail(400, { error: 'Missing request ID' });
		}

		const result = await deleteSecretRequest(event.params.id, user.id, signedInAudit(event));
		if (!result) {
			return fail(404, { error: 'Request not found' });
		}

		return redirectLocalized(303, '/account/requests');
	}
};
