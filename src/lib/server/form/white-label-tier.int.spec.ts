import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { MembershipRole, SecretType, TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { whiteLabelSite } from '#lib/server/db/schema.ts';
import { getEffectiveTierForUser } from '#lib/server/organization.ts';
import { invoke } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));
vi.mock('#lib/domains.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/domains.ts')>()),
	addDomainToVercel: vi.fn(async () => ({})),
	removeDomainFromVercelProject: vi.fn(async () => ({}))
}));

const { saveWhiteLabelDomain, saveWhiteLabelMeta } = await import('./actions');

// Signed-in requests carry the tier hooks.server.ts derives: the best of the
// user's own plan and every organization they belong to.
const locals = async (actor: User) => ({
	user: sessionUser(actor),
	effectiveTier: await getEffectiveTierForUser(
		actor.id,
		actor.subscriptionTier ?? TierOptions.CONFIDENTIAL
	)
});

const siteOf = async (organizationId: string) =>
	(
		await db.select().from(whiteLabelSite).where(eq(whiteLabelSite.organizationId, organizationId))
	)[0];

const saveMeta = async (actor: User, organizationId: string) =>
	(await invoke(saveWhiteLabelMeta, {
		superform: {
			organizationId,
			isPrivate: false,
			locale: 'en',
			enabledSecretTypes: [SecretType.TEXT],
			enableSecretRequests: false
		},
		locals: await locals(actor)
	})) as { status?: number };

const saveDomain = async (actor: User, organizationId: string) =>
	(await invoke(saveWhiteLabelDomain, {
		superform: {
			organizationId,
			name: 'Tenant',
			customDomain: `${organizationId.slice(0, 8)}.example.test`
		},
		locals: await locals(actor)
	})) as { status?: number };

/** An admin of a white-label org who also administers an org without the plan. */
const adminOfPaidAndFreeOrg = async () => {
	const admin = await createUser();
	const paid = await createOrganization([{ userId: admin.id, role: MembershipRole.ADMIN }], {
		subscriptionTier: TierOptions.SECRET_SERVICE
	});
	const free = await createOrganization([{ userId: admin.id, role: MembershipRole.OWNER }]);
	return { admin, paid, free };
};

describe('white-label actions are gated on the target organization plan', () => {
	test('an admin can configure the white-label site of the org that pays for it', async () => {
		const { admin, paid } = await adminOfPaidAndFreeOrg();

		expect((await saveMeta(admin, paid.id)).status).toBeUndefined();
		expect(await siteOf(paid.id)).toBeDefined();
	});

	test("another org's plan doesn't let an admin white-label an org without it", async () => {
		const { admin, free } = await adminOfPaidAndFreeOrg();

		expect((await saveMeta(admin, free.id)).status).toBeGreaterThanOrEqual(400);
		expect((await saveDomain(admin, free.id)).status).toBeGreaterThanOrEqual(400);
		expect(await siteOf(free.id)).toBeUndefined();
	});

	test('a user paying for white-label personally can still set up their org', async () => {
		const owner = await createUser({ subscriptionTier: TierOptions.SECRET_SERVICE });
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);

		expect((await saveDomain(owner, org.id)).status).toBeUndefined();
		expect((await saveMeta(owner, org.id)).status).toBeUndefined();
		expect((await siteOf(org.id))?.enabledSecretTypes).toEqual([SecretType.TEXT]);
	});
});
