// Organization policy for AI agents (server only): owners and admins decide whether
// members may connect agents (the scrt.link MCP server) to scrt.link. Enforced in
// #lib/server/api-auth.ts for every API request that identifies as an agent.

import { type Action, fail } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { auditRequestContext, recordAuditEvent } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { membership, organization } from '#lib/server/db/schema.ts';

/** Turns agent access on or off for an organization. Owners and admins only; audited. */
export const setOrganizationAllowAgentAccess: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');

	const organizationId = event.params.orgId;
	if (!organizationId) return fail(400, { error: 'Missing organization.' });

	const [org] = await db
		.select({
			id: organization.id,
			name: organization.name,
			allowAgentAccess: organization.allowAgentAccess
		})
		.from(organization)
		.innerJoin(
			membership,
			and(
				eq(membership.organizationId, organization.id),
				eq(membership.userId, user.id),
				inArray(membership.role, [MembershipRole.OWNER, MembershipRole.ADMIN])
			)
		)
		.where(eq(organization.id, organizationId));
	if (!org) return fail(403, { error: m.org_agents_error_permission() });

	const allowAgentAccess = (await event.request.formData()).get('allowAgentAccess') === 'true';
	if (allowAgentAccess === org.allowAgentAccess) return { allowAgentAccess };

	await db.transaction(async (tx) => {
		await tx.update(organization).set({ allowAgentAccess }).where(eq(organization.id, org.id));
		await recordAuditEvent(
			{
				organizationId: org.id,
				action: allowAgentAccess
					? AuditAction.ORGANIZATION_AGENT_ACCESS_ENABLED
					: AuditAction.ORGANIZATION_AGENT_ACCESS_DISABLED,
				actor: { type: 'user', userId: user.id, email: user.email },
				target: { type: 'organization', id: org.id, label: org.name },
				context: auditRequestContext(event)
			},
			tx
		);
	});

	return { allowAgentAccess };
};
