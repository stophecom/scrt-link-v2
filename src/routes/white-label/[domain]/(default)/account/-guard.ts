import type { Guard } from 'svelte-guard';

import { isUserAllowedOnWhiteLabelSite } from '#lib/server/whiteLabelSite.ts';

export const guard: Guard = async ({ locals }) => {
	if (!locals.user) {
		return false; // 403 (svelte-guard's default denial)
	}

	// Re-check authorization on every request, not just at login: a session alone
	// must never grant access to the account area of a white-label site. Only the
	// owner and members of the assigned organization belong here.
	if (!(await isUserAllowedOnWhiteLabelSite(locals.whiteLabelSite, locals.user.id))) {
		return false; // 403
	}

	return true;
};
