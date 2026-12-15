import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';

import { Role } from '#lib/data/enums.ts';
import { m } from '#lib/paraglide/messages.js';
import { getAdminUserDetail, requireAdmin, setUserRole } from '#lib/server/admin.ts';
import { auditRequestContext } from '#lib/server/audit.ts';

import type { Actions, PageServerLoad } from './$types';

// A malformed id would make Postgres reject the query: treat it as not found.
const userIdSchema = z.uuid();

export const load: PageServerLoad = async ({ locals, params }) => {
	const admin = requireAdmin(locals);

	const userId = userIdSchema.safeParse(params.userId);
	const detail = userId.success ? await getAdminUserDetail(userId.data) : null;
	if (!detail) error(404, m.admin_user_not_found());

	return {
		pageTitle: detail.email,
		detail,
		isSelf: detail.id === admin.id
	};
};

export const actions: Actions = {
	setRole: async (event) => {
		const admin = requireAdmin(event.locals);

		const userId = userIdSchema.safeParse(event.params.userId);
		const role = z.enum(Role).safeParse((await event.request.formData()).get('role'));
		if (!userId.success || !role.success) {
			return fail(400, { error: m.admin_user_role_error_invalid() });
		}

		const result = await setUserRole({
			admin,
			targetUserId: userId.data,
			role: role.data,
			context: auditRequestContext(event)
		});

		if (!result.ok) {
			switch (result.reason) {
				case 'self_demotion':
					return fail(403, { error: m.admin_user_role_error_self() });
				case 'not_admin':
					return fail(403, { error: m.admin_user_role_error_not_admin() });
				case 'not_found':
					return fail(404, { error: m.admin_user_not_found() });
			}
		}

		return { success: true, role: role.data };
	}
};
