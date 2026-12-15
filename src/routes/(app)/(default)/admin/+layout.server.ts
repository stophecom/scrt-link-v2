import { requireAdmin } from '#lib/server/admin.ts';

import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	return { isPersistentHeader: true };
};
