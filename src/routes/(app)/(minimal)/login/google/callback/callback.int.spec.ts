import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { google } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { session, user } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/user.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/user.ts')>()),
	welcomeNewUser: vi.fn()
}));

const { GET } = await import('./+server');

const STATE = 'state-123';
const cookies = { google_oauth_state: STATE, google_code_verifier: 'verifier-123' };

type GoogleProfile = { sub: string; email: string; email_verified?: boolean; name?: string };

const mockGoogle = (profile: GoogleProfile, { ok = true } = {}) => {
	vi.spyOn(google, 'validateAuthorizationCode').mockResolvedValue({
		accessToken: () => 'access-token'
	} as never);
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify(profile), { status: ok ? 200 : 401 }))
	);
};

const callback = (query = `code=abc&state=${STATE}`) =>
	invoke(GET, { url: `http://localhost:5173/login/google/callback?${query}`, cookies });

const sessionsOf = async (userId: string) =>
	db.select().from(session).where(eq(session.userId, userId));

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('Google OAuth callback', () => {
	test('a state mismatch is rejected before any token exchange', async () => {
		mockGoogle({ sub: 'g1', email: 'a@example.test', email_verified: true });

		const response = await callback('code=abc&state=forged');

		expect(response.status).toBe(400);
		expect(google.validateAuthorizationCode).not.toHaveBeenCalled();
	});

	test('a verified Google email signs into the existing account', async () => {
		const existing = await createUser({ email: 'owner@example.test' });
		mockGoogle({ sub: 'g-owner', email: 'owner@example.test', email_verified: true });

		const response = await callback();

		expect(response.status).toBe(302);
		expect(await sessionsOf(existing.id)).toHaveLength(1);
	});

	test('an unverified Google email cannot take over an existing account', async () => {
		// Anyone can put an arbitrary, unverified email on a Google account.
		const victim = await createUser({ email: 'victim@example.test', emailVerified: true });
		mockGoogle({ sub: 'g-attacker', email: 'victim@example.test', email_verified: false });

		const response = await callback();

		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(await sessionsOf(victim.id)).toHaveLength(0);
		const [row] = await db.select().from(user).where(eq(user.id, victim.id));
		expect(row.googleId).toBeNull();
		expect(row.emailVerified).toBe(true);
	});

	test('an unverified Google email does not create an account either', async () => {
		mockGoogle({ sub: 'g-new', email: 'new@example.test', email_verified: false });

		const response = await callback();

		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(await db.select().from(user).where(eq(user.email, 'new@example.test'))).toEqual([]);
	});

	test('a failed userinfo request does not sign anyone in', async () => {
		const existing = await createUser({ email: 'owner@example.test' });
		mockGoogle({ sub: 'g', email: 'owner@example.test', email_verified: true }, { ok: false });

		const response = await callback();

		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(await sessionsOf(existing.id)).toHaveLength(0);
	});
});
