import { error } from '@sveltejs/kit';
import { z } from 'zod';

import { m } from '#lib/paraglide/messages.js';
import { getAdminOrganizationDetail, requireAdmin } from '#lib/server/admin.ts';

import type { PageServerLoad } from './$types';

// A malformed id would make Postgres reject the query: treat it as not found.
const organizationIdSchema = z.uuid();

export const load: PageServerLoad = async ({ locals, params }) => {
	requireAdmin(locals);

	const organizationId = organizationIdSchema.safeParse(params.orgId);
	const detail = organizationId.success
		? await getAdminOrganizationDetail(organizationId.data)
		: null;
	if (!detail) error(404, m.admin_org_not_found());

	return { pageTitle: detail.name, detail };
};
