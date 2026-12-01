import { error } from '@sveltejs/kit';
import type { Guard } from 'svelte-guard';

import { isOriginalHostname } from '$lib/app-routing';
import { TierOptions } from '$lib/data/enums';
import { redirectLocalized } from '$lib/i18n';
import * as auth from '$lib/server/auth';
import { isMemberOfOrganization } from '$lib/server/organization';
import { isUserAllowedOnWhiteLabelSite } from '$lib/server/whiteLabelSite';

// Guards run in `handle`, before any form action. Site-level rules belong here
// rather than in a `load`: a POST executes the action before load functions run
// (and `use:enhance` requests never run them), so a check that only lives in a
// load function does not protect the action behind it.
export const guard: Guard = async (event) => {
	const { params, locals, url } = event;
	const hostNameFromParams = params.domain;

	if (!hostNameFromParams) {
		throw error(500, `No white-label domain parameter found`);
	}

	const whiteLabel = locals.whiteLabelSite;

	if (!whiteLabel) {
		throw error(500, `No data for ${hostNameFromParams} found.`);
	}

	// We don't want to expose white-label pages via /white-label/example.com.
	// Personal sites: only the owner. Org sites: verified org members only.
	if (isOriginalHostname(url.hostname)) {
		const userId = locals.user?.id;
		if (!userId) {
			redirectLocalized(307, '/login');
			return true;
		}

		const isPersonalOwner = whiteLabel.userId !== null && userId === whiteLabel.userId;
		const isOrgMember =
			whiteLabel.userId === null &&
			whiteLabel.organizationId !== null &&
			(await isMemberOfOrganization(userId, whiteLabel.organizationId));

		if (!isPersonalOwner && !isOrgMember) {
			redirectLocalized(307, '/login');
		}

		return true;
	}

	// Custom domain: the tenant's real origin.

	// An unpublished site serves nothing — actions included. (Owners preview it
	// through /white-label/[domain] on the original host, handled above.)
	if (!whiteLabel.published) {
		throw error(403, `Page is not published.`);
	}

	// A session only counts on a tenant if its user belongs there. Session cookies
	// are per origin, so one on this host was issued by this host — if its user is
	// no longer allowed (removed from the org, or an account that predates the
	// invitation gate), the session is dead weight: revoke it and serve the request
	// as anonymous instead of letting it keep working outside /account.
	if (locals.user && !(await isUserAllowedOnWhiteLabelSite(whiteLabel, locals.user.id))) {
		if (locals.session) {
			await auth.invalidateSession(locals.session.id);
		}
		auth.deleteSessionTokenCookie(event);

		locals.user = null;
		locals.session = null;
		locals.effectiveTier = TierOptions.CONFIDENTIAL;
	}

	return true;
};
