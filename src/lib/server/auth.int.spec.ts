import { sha256Hash } from '@scrt-link/core';
import { describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { session } from '#lib/server/db/schema.ts';
import { createOrganization, createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {}, getActiveSubscription: vi.fn() }));

const { validateSessionToken } = await import('./auth');

const signIn = async (userId: string) => {
	const token = `token-${crypto.randomUUID()}`;
	await db.insert(session).values({
		id: await sha256Hash(token),
		userId,
		expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)
	});
	return token;
};

describe('validateSessionToken', () => {
	test('returns the user once and the personal tier when there is no organization', async () => {
		const member = await createUser({ subscriptionTier: TierOptions.SECRET });

		const result = await validateSessionToken(await signIn(member.id));

		expect(result.user?.id).toBe(member.id);
		expect(result.effectiveTier).toBe(TierOptions.SECRET);
	});

	test('combines the tiers of every organization in the same lookup', async () => {
		const member = await createUser({ subscriptionTier: TierOptions.CONFIDENTIAL });
		await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		await createOrganization([{ userId: member.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.SECRET_SERVICE
		});

		const result = await validateSessionToken(await signIn(member.id));

		expect(result.user?.id).toBe(member.id);
		// Member of Top Secret Service (→ Top Secret) + owner of Secret Service.
		expect(result.effectiveTier).toBe(TierOptions.TOP_SECRET_SERVICE);
	});

	test('an unknown token yields no user and no tier', async () => {
		expect(await validateSessionToken('unknown')).toEqual({
			session: null,
			user: null,
			effectiveTier: null
		});
	});
});
