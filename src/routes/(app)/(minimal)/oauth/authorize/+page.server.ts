// OAuth consent page for MCP clients (Claude, ChatGPT): the person signs in and allows the
// chat app to create secrets with their account. Issues the authorization code
// (#lib/server/oauth.ts). Signed-out visitors go to /login and come back here after it.

import { redirect } from '@sveltejs/kit';

import { redirectLocalized } from '#lib/i18n.ts';
import { isAgentAllowed } from '#lib/server/api-auth.ts';
import { setLoginReturn } from '#lib/server/login-return.ts';
import {
	clientRedirect,
	createAuthorizationCode,
	mcpResourceUrl,
	OAuthRequestError,
	parseAuthorizationRequest
} from '#lib/server/oauth.ts';

import type { Actions, PageServerLoad } from './$types';

/**
 * Redirects to the chat app. External by design: the URI was registered by the client and
 * matched exactly (#lib/server/oauth.ts parseAuthorizationRequest).
 */
function toClient(status: 302 | 303, location: string): never {
	redirect(status, location, { external: true });
}

/** Parses the authorization request from a query string (`?client_id=…`). */
const parse = async (search: string, origin: string) => {
	try {
		return await parseAuthorizationRequest(new URLSearchParams(search), {
			defaultResource: mcpResourceUrl(origin)
		});
	} catch (e) {
		if (e instanceof OAuthRequestError) return null;
		throw e;
	}
};

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	const parsed = await parse(url.search, url.origin);
	// Errors are shown, never redirected to the client. Anyone can register a client with
	// any HTTPS redirect URI, so redirecting before the person has acted on this page
	// would make scrt.link an open redirect (RFC 9700 §4.11.2).
	if (!parsed?.ok) return { status: 'invalid' as const };

	if (!locals.user) {
		setLoginReturn(cookies, `/oauth/authorize${url.search}`);
		return redirectLocalized(303, '/login');
	}

	if (!(await isAgentAllowed({ userId: locals.user.id, organizationId: null }))) {
		return { status: 'agents-off' as const };
	}

	return {
		status: 'consent' as const,
		clientName: parsed.request.clientName,
		redirectHost: new URL(parsed.request.redirectUri).host,
		email: locals.user.email,
		// Posted back with the decision, since a form action replaces the query string.
		search: url.search
	};
};

export const actions: Actions = {
	default: async ({ request, url, locals }) => {
		const form = await request.formData();
		const parsed = await parse(String(form.get('search') ?? ''), url.origin);
		if (!parsed?.ok || !locals.user) return redirectLocalized(303, '/oauth/authorize');

		const { request: authorization } = parsed;
		if (form.get('decision') !== 'allow') {
			toClient(
				303,
				clientRedirect(authorization.redirectUri, authorization.state, { error: 'access_denied' })
			);
		}
		if (!(await isAgentAllowed({ userId: locals.user.id, organizationId: null }))) {
			toClient(
				303,
				clientRedirect(authorization.redirectUri, authorization.state, { error: 'access_denied' })
			);
		}

		const code = await createAuthorizationCode(authorization, locals.user.id);
		toClient(303, clientRedirect(authorization.redirectUri, authorization.state, { code }));
	}
};
