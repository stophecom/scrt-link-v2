import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { MembershipRole } from '$lib/data/enums';
import { db } from '$lib/server/db';
import { invite, membership } from '$lib/server/db/schema';

import { makeEvent } from '../../../test/integration/event';
import { createInvite, createOrganization, createUser } from '../../../test/integration/factories';

vi.mock('$lib/server/stripe', () => ({ default: {} }));
vi.mock('$lib/server/organization', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/organization')>()),
	syncOrgSeatCount: vi.fn(async () => {})
}));

const { removeOrganizationMember } = await import('./actions');

type User = Awaited<ReturnType<typeof createUser>>;

const remove = async (actor: User, form: Record<string, string>) => {
	const { event } = makeEvent({ form, locals: { user: actor } as never });
	return (await removeOrganizationMember(event as never)) as { status?: number };
};

const inviteExists = async (id: string) =>
	(await db.select().from(invite).where(eq(invite.id, id))).length === 1;

describe('removeOrganizationMember: pending invites', () => {
	test('an owner can revoke an invite of their own organization', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);
		const pending = await createInvite(org.id, owner.id);

		const result = await remove(owner, { organizationId: org.id, inviteId: pending.id });

		expect(result.status).toBeUndefined();
		expect(await inviteExists(pending.id)).toBe(false);
	});

	test("an owner can't revoke another organization's invite through their own", async () => {
		const attacker = await createUser();
		const ownOrg = await createOrganization([{ userId: attacker.id, role: MembershipRole.OWNER }]);

		const victim = await createUser();
		const victimOrg = await createOrganization([{ userId: victim.id, role: MembershipRole.OWNER }]);
		const victimInvite = await createInvite(victimOrg.id, victim.id);

		const result = await remove(attacker, { organizationId: ownOrg.id, inviteId: victimInvite.id });

		expect(result.status).toBeGreaterThanOrEqual(400);
		expect(await inviteExists(victimInvite.id)).toBe(true);
	});

	test("a plain member can't revoke invites by naming themselves", async () => {
		const owner = await createUser();
		const member = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: member.id, role: MembershipRole.MEMBER }
		]);
		const pending = await createInvite(org.id, owner.id);

		const result = await remove(member, {
			organizationId: org.id,
			userId: member.id,
			inviteId: pending.id
		});

		expect(result.status).toBeGreaterThanOrEqual(400);
		expect(await inviteExists(pending.id)).toBe(true);
		// And the member is still in the org: the request was refused, not re-routed.
		const memberships = await db.select().from(membership).where(eq(membership.userId, member.id));
		expect(memberships).toHaveLength(1);
	});
});

describe('removeOrganizationMember: members', () => {
	test('a member can leave an organization', async () => {
		const owner = await createUser();
		const member = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: member.id, role: MembershipRole.MEMBER }
		]);

		const result = await remove(member, { organizationId: org.id, userId: member.id });

		expect(result.status).toBeUndefined();
		expect(await db.select().from(membership).where(eq(membership.userId, member.id))).toEqual([]);
	});

	test("a member can't remove another member", async () => {
		const owner = await createUser();
		const member = await createUser();
		const other = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: member.id, role: MembershipRole.MEMBER },
			{ userId: other.id, role: MembershipRole.MEMBER }
		]);

		const result = await remove(member, { organizationId: org.id, userId: other.id });

		expect(result.status).toBe(401);
		expect(await db.select().from(membership).where(eq(membership.userId, other.id))).toHaveLength(
			1
		);
	});

	test("an admin can't remove an owner", async () => {
		const owner = await createUser();
		const admin = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: admin.id, role: MembershipRole.ADMIN }
		]);

		const result = await remove(admin, { organizationId: org.id, userId: owner.id });

		expect(result.status).toBe(403);
	});

	test("the last owner can't leave", async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);

		const result = await remove(owner, { organizationId: org.id, userId: owner.id });

		expect(result.status).toBe(400);
	});
});
