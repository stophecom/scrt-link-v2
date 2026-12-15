import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { auditEvent, organization } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createOrganization, createUser, sessionUser } from '#test/integration/factories.ts';

const { setOrganizationAllowAgentAccess } = await import('./agent-actions');

const toggle = (userRow: Awaited<ReturnType<typeof createUser>>, orgId: string, value: boolean) =>
	invoke(setOrganizationAllowAgentAccess, {
		form: { allowAgentAccess: String(value) },
		params: { orgId },
		locals: { user: sessionUser(userRow) }
	});

const orgRow = async (id: string) =>
	(await db.select().from(organization).where(eq(organization.id, id)))[0];

describe('setOrganizationAllowAgentAccess', () => {
	test.each([MembershipRole.OWNER, MembershipRole.ADMIN])(
		'an %s can turn agent access off and on, and it is audited',
		async (role) => {
			const admin = await createUser();
			const org = await createOrganization([{ userId: admin.id, role }]);

			expect(await toggle(admin, org.id, false)).toEqual({ allowAgentAccess: false });
			expect((await orgRow(org.id)).allowAgentAccess).toBe(false);

			expect(await toggle(admin, org.id, true)).toEqual({ allowAgentAccess: true });
			expect((await orgRow(org.id)).allowAgentAccess).toBe(true);

			const actions = (
				await db
					.select({ action: auditEvent.action })
					.from(auditEvent)
					.where(eq(auditEvent.organizationId, org.id))
					.orderBy(auditEvent.occurredAt)
			).map((row) => row.action);
			expect(actions).toEqual([
				AuditAction.ORGANIZATION_AGENT_ACCESS_DISABLED,
				AuditAction.ORGANIZATION_AGENT_ACCESS_ENABLED
			]);
		}
	);

	test('a member cannot change it', async () => {
		const member = await createUser();
		const org = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }]);

		expect(await toggle(member, org.id, false)).toMatchObject({ status: 403 });
		expect((await orgRow(org.id)).allowAgentAccess).toBe(true);
	});

	test("someone outside the organization can't change it", async () => {
		const owner = await createUser();
		const stranger = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);

		expect(await toggle(stranger, org.id, false)).toMatchObject({ status: 403 });
		expect((await orgRow(org.id)).allowAgentAccess).toBe(true);
	});

	test('setting the current value records nothing', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);

		expect(await toggle(owner, org.id, true)).toEqual({ allowAgentAccess: true });
		expect(await db.select().from(auditEvent)).toHaveLength(0);
	});
});
