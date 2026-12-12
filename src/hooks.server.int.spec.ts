import { sha256Hash } from '@scrt-link/core';
import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, test } from 'vitest';

import { generateBase64Token } from '#lib/crypto.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { sessionCookieName } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { session } from '#lib/server/db/schema.ts';
import { makeEvent } from '#test/integration/event.ts';
import { createUser } from '#test/integration/factories.ts';

import { handleAuth } from './hooks.server';

const resolveLocals = async (cookies: Record<string, string> = {}) => {
	const { event } = makeEvent<RequestEvent>({ cookies });
	await handleAuth({ event, resolve: async () => new Response() });
	return event.locals;
};

// Signed-out visitors must get the anonymous limits the create form shows them
// (no tier), not the free account's: otherwise the server refuses what the form
// offers, or allows what it withholds.
describe('handleAuth: effective tier', () => {
	test('is null without a session cookie', async () => {
		const locals = await resolveLocals();

		expect(locals.user).toBeNull();
		expect(locals.effectiveTier).toBeNull();
	});

	test('is null for a session that does not exist', async () => {
		const locals = await resolveLocals({ [sessionCookieName]: generateBase64Token() });

		expect(locals.user).toBeNull();
		expect(locals.effectiveTier).toBeNull();
	});

	test('is the free plan for a signed-in free account', async () => {
		const user = await createUser({ subscriptionTier: TierOptions.CONFIDENTIAL });
		const token = generateBase64Token();
		await db.insert(session).values({
			id: await sha256Hash(token),
			userId: user.id,
			expiresAt: new Date(Date.now() + 60_000)
		});

		const locals = await resolveLocals({ [sessionCookieName]: token });

		expect(locals.user?.id).toBe(user.id);
		expect(locals.effectiveTier).toBe(TierOptions.CONFIDENTIAL);
	});
});
