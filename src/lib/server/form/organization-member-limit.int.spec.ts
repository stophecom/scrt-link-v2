import { sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { invite, membership } from '#lib/server/db/schema.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import {
	createInvite,
	createOrganization,
	createUser,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

const mail = vi.hoisted(() => ({ invitation: vi.fn(async () => {}) }));
vi.mock('#lib/server/transactional-email.ts', () => ({
	sendOrganisationInvitationEmail: mail.invitation
}));

const { addMemberToOrganization } = await import('./actions');
const { actions: inviteActions } =
	await import('../../../routes/(app)/(minimal)/invite/[token]/+page.server');

/** An org on `tier` with `members` members; the first is the owner. */
const orgWith = async (members: number, tier: TierOptions | null) => {
	const users = await Promise.all(Array.from({ length: members }, () => createUser()));
	const org = await createOrganization(
		users.map((u, i) => ({
			userId: u.id,
			role: i === 0 ? MembershipRole.OWNER : MembershipRole.MEMBER
		})),
		tier ? { subscriptionTier: tier } : {}
	);
	return { owner: users[0], org };
};

const inviteSomeone = async (actor: User, organizationId: string) =>
	(await invoke(addMemberToOrganization, {
		form: { organizationId, email: `new-${crypto.randomUUID()}@example.test`, role: 'Member' },
		locals: { user: sessionUser(actor) }
	})) as { status?: number; data?: { form: { message?: { title?: string } } } };

beforeEach(() => {
	mail.invitation.mockClear();
});

const pendingInvites = async (organizationId: string) =>
	(await db.select().from(invite).where(eq(invite.organizationId, organizationId))).length;

describe('addMemberToOrganization: member limit', () => {
	test('an owner can invite while the plan has room', async () => {
		const { owner, org } = await orgWith(9, TierOptions.SECRET_SERVICE);

		const result = await inviteSomeone(owner, org.id);

		expect(result.status).toBeUndefined();
		expect(await pendingInvites(org.id)).toBe(1);
	});

	test('a full plan refuses another invite', async () => {
		const { owner, org } = await orgWith(10, TierOptions.SECRET_SERVICE);

		const result = await inviteSomeone(owner, org.id);

		expect(result.status).toBe(403);
		expect(await pendingInvites(org.id)).toBe(0);
		expect(mail.invitation).not.toHaveBeenCalled();
	});

	test('pending invites take seats', async () => {
		const { owner, org } = await orgWith(8, TierOptions.SECRET_SERVICE);
		await createInvite(org.id, owner.id);
		await createInvite(org.id, owner.id);

		const result = await inviteSomeone(owner, org.id);

		expect(result.status).toBe(403);
	});

	test('Top Secret Service allows 50 members', async () => {
		const { owner, org } = await orgWith(49, TierOptions.TOP_SECRET_SERVICE);

		expect((await inviteSomeone(owner, org.id)).status).toBeUndefined();
		expect((await inviteSomeone(owner, org.id)).status).toBe(403);
	});

	test('an org without a business plan is not limited here (checkout checks it)', async () => {
		const { owner, org } = await orgWith(11, null);

		const result = await inviteSomeone(owner, org.id);

		expect(result.status).toBeUndefined();
	});
});

describe('acceptInvitation: member limit', () => {
	test('joining is refused when the plan is already full (e.g. after a downgrade)', async () => {
		const { owner, org } = await orgWith(10, TierOptions.SECRET_SERVICE);
		const token = crypto.randomUUID();
		await createInvite(org.id, owner.id, { token: await sha256Hash(token) });

		const result = await orHttpError(invoke(inviteActions.acceptInvitation, { params: { token } }));

		expect(result).toMatchObject({ status: 403 });
		const members = await db.select().from(membership).where(eq(membership.organizationId, org.id));
		expect(members).toHaveLength(10);
		expect(await pendingInvites(org.id)).toBe(1);
	});
});
