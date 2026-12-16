import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';

import { Role } from '#lib/data/enums.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	getAdminUserDetail,
	requireAdmin,
	roleChangeRefusal,
	setUserRole,
	type SetUserRoleResult
} from '#lib/server/admin.ts';
import { auditRequestContext } from '#lib/server/audit.ts';
import { isMfaEnabled, isTotpCodeFormat, verifySecondFactor } from '#lib/server/mfa.ts';

import type { Actions, PageServerLoad } from './$types';

// A malformed id would make Postgres reject the query: treat it as not found.
const userIdSchema = z.uuid();

const refused = (reason: Extract<SetUserRoleResult, { ok: false }>['reason']) => {
	switch (reason) {
		case 'self_demotion':
			return fail(403, { error: m.admin_user_role_error_self() });
		case 'not_admin':
			return fail(403, { error: m.admin_user_role_error_not_admin() });
		case 'not_found':
			return fail(404, { error: m.admin_user_not_found() });
	}
};

export const load: PageServerLoad = async ({ locals, params }) => {
	const admin = requireAdmin(locals);

	const userId = userIdSchema.safeParse(params.userId);
	const detail = userId.success ? await getAdminUserDetail(userId.data) : null;
	if (!detail) error(404, m.admin_user_not_found());

	return {
		pageTitle: detail.email,
		detail,
		isSelf: detail.id === admin.id,
		// Role changes need the admin's own TOTP code: without two-factor they can't make any.
		canChangeRoles: await isMfaEnabled(admin.id)
	};
};

export const actions: Actions = {
	setRole: async (event) => {
		const admin = requireAdmin(event.locals);

		const formData = await event.request.formData();
		const userId = userIdSchema.safeParse(event.params.userId);
		const role = z.enum(Role).safeParse(formData.get('role'));
		if (!userId.success || !role.success) {
			return fail(400, { error: m.admin_user_role_error_invalid() });
		}

		// Refuse what can't succeed before the code is checked: checking it uses it up.
		const refusal = await roleChangeRefusal({
			adminId: admin.id,
			targetUserId: userId.data,
			role: role.data
		});
		if (refusal) return refused(refusal);

		// Granting or revoking admin is the most powerful change there is, so a stolen
		// session alone must not be enough: the admin confirms it with a current code
		// from their authenticator app. Backup codes are refused here on purpose; they
		// are for getting back into an account, not for confirming changes.
		if (!(await isMfaEnabled(admin.id))) {
			return fail(403, { error: m.admin_user_role_error_mfa_required() });
		}
		const code = String(formData.get('code') ?? '').trim();
		if (!isTotpCodeFormat(code)) {
			return fail(400, { error: m.admin_user_role_error_code() });
		}
		const verification = await verifySecondFactor(admin.id, code);
		if (verification.status === 'locked') {
			return fail(429, { error: m.admin_user_role_error_locked() });
		}
		if (verification.status !== 'valid') {
			return fail(400, { error: m.admin_user_role_error_code() });
		}

		const result = await setUserRole({
			admin,
			targetUserId: userId.data,
			role: role.data,
			context: auditRequestContext(event)
		});

		if (!result.ok) return refused(result.reason);

		return { success: true, role: role.data };
	}
};
