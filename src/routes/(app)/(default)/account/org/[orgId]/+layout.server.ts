import { error } from '@sveltejs/kit';
import { and, eq, getTableColumns } from 'drizzle-orm';

import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { db } from '#lib/server/db/index.ts';
import { membership, organization } from '#lib/server/db/schema.ts';

import type { LayoutServerLoad } from './$types';

// Every org page (overview, billing, logs, API, white-label, DPA) waits for this load, so
// it only reads the database. The Stripe subscription is loaded by the pages that show
// it: the overview (for owners and admins) and billing.
export const load: LayoutServerLoad = async ({ locals, params }) => {
	const user = locals.user;
	if (!user) return redirectLocalized(307, '/signup');

	const orgId = params.orgId;

	// The organization, only if the user is a member of it.
	const [row] = await db
		.select({ ...getTableColumns(organization), role: membership.role })
		.from(organization)
		.innerJoin(
			membership,
			and(eq(membership.organizationId, organization.id), eq(membership.userId, user.id))
		)
		.where(eq(organization.id, orgId))
		.limit(1);

	if (!row) {
		return error(403, 'You are not a member of this organization.');
	}

	return {
		org: row,
		isOrgOwner: row.role === MembershipRole.OWNER,
		isOrgAdmin: row.role === MembershipRole.ADMIN
	};
};
