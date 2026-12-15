import type { Guard } from 'svelte-guard';

import { Role } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';

// First line of defense for /admin. Loads and actions check again with
// `requireAdmin` (#lib/server/admin.ts), since they can run without the hooks.
export const guard: Guard = async ({ locals }) => {
	if (!locals.user) {
		redirectLocalized(307, '/login');
	}
	if (locals.user?.role !== Role.ADMIN) {
		redirectLocalized(307, '/');
	}
	return true;
};
