import { describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { createOrganization, createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {}, getActiveSubscription: vi.fn() }));

const { getEffectiveTierForUser } = await import('./organization');

const effectiveTier = async (personal: TierOptions, orgTier: TierOptions, role: MembershipRole) => {
	const member = await createUser({ subscriptionTier: personal });
	await createOrganization([{ userId: member.id, role }], { subscriptionTier: orgTier });
	return getEffectiveTierForUser(member.id, personal);
};

describe('getEffectiveTierForUser', () => {
	test('a paying Top Secret user who owns a Secret Service org keeps API access', async () => {
		expect(
			await effectiveTier(TierOptions.TOP_SECRET, TierOptions.SECRET_SERVICE, MembershipRole.OWNER)
		).toBe(TierOptions.TOP_SECRET_SERVICE);
	});

	test('org admins get the org plan, members get its personal equivalent', async () => {
		expect(
			await effectiveTier(
				TierOptions.CONFIDENTIAL,
				TierOptions.SECRET_SERVICE,
				MembershipRole.ADMIN
			)
		).toBe(TierOptions.SECRET_SERVICE);
		expect(
			await effectiveTier(
				TierOptions.CONFIDENTIAL,
				TierOptions.TOP_SECRET_SERVICE,
				MembershipRole.MEMBER
			)
		).toBe(TierOptions.TOP_SECRET);
	});

	test('an org never lowers the personal plan', async () => {
		expect(
			await effectiveTier(TierOptions.TOP_SECRET, TierOptions.SECRET_SERVICE, MembershipRole.MEMBER)
		).toBe(TierOptions.TOP_SECRET);
		expect(
			await effectiveTier(TierOptions.TOP_SECRET, TierOptions.CONFIDENTIAL, MembershipRole.OWNER)
		).toBe(TierOptions.TOP_SECRET);
	});
});
