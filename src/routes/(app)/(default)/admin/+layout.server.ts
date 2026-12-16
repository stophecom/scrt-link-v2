import { requireAdmin } from '#lib/server/admin.ts';

import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, setHeaders }) => {
	requireAdmin(locals);
	// Admin pages show other people's data: never keep them in a shared or browser cache.
	setHeaders({ 'cache-control': 'private, no-store' });
	return { isPersistentHeader: true };
};
