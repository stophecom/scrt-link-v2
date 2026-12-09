import { generateHOTP } from '@oslojs/otp';
import { isRedirect, type RequestEvent } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { scryptHash } from '$lib/crypto';
import { MembershipRole } from '$lib/data/enums';
import { db } from '$lib/server/db';
import {
	apiKey,
	mfaChallenge,
	organization,
	session,
	user as userTable,
	userEncryptionKey,
	userMfa,
	userMfaBackupCode
} from '$lib/server/db/schema';
import { makeEvent } from '$test/integration/event';
import { createOrganization, createUser, sessionUser } from '$test/integration/factories';

vi.mock('$lib/server/transactional-email', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/transactional-email')>()),
	trySendMfaAlertEmail: vi.fn(async () => {})
}));

const { loginWithPassword } = await import('$lib/server/form/actions');
const mfaActions = await import('$lib/server/form/mfa-actions');
const mfa = await import('$lib/server/mfa');
const { trySendMfaAlertEmail } = await import('$lib/server/transactional-email');
const { handleMfaRequirement } = await import('$lib/server/mfa-guard');
const secretsApi = await import('../../routes/api/v1/secrets/+server');

// The client sends a 64-char auth verifier in place of the password.
const VERIFIER = 'a'.repeat(64);

type Jar = Map<string, string>;

/** Runs a handler with a cookie jar that carries over between steps, like a browser. */
async function run<T>(
	handler: (event: RequestEvent) => T,
	init: Parameters<typeof makeEvent>[0] & { jar?: Jar } = {}
) {
	const { jar = new Map(), ...rest } = init;
	const { event, cookies } = makeEvent<RequestEvent>({ ...rest, cookies: Object.fromEntries(jar) });
	let result: Awaited<T> | { redirect: string; status: number };
	try {
		result = await handler(event);
	} catch (e) {
		if (!isRedirect(e)) throw e;
		result = { redirect: e.location, status: e.status };
	}
	jar.clear();
	for (const [name, value] of cookies) jar.set(name, value);
	return { result, jar, event };
}

const failureData = (result: unknown) =>
	(result as { data?: { error?: string; restart?: boolean } }).data;

const sessionsOf = (userId: string) => db.select().from(session).where(eq(session.userId, userId));

/** A user with a password, encryption keys and two-factor authentication on. */
async function createMfaUser() {
	const account = await createUser({
		passwordHash: await scryptHash(VERIFIER),
		authVersion: 2,
		encryptionEnabled: true
	});
	await db.insert(userEncryptionKey).values({
		userId: account.id,
		pdkSalt: '00'.repeat(16),
		encryptedMasterKey: 'wrapped-master-key'
	});
	const setup = await mfa.startMfaSetup(account.id, account.email);
	const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, account.id));
	const secret = await mfa.decryptTotpSecret(account.id, row.encryptedSecret);
	const backupCodes = (await mfa.confirmMfaSetup(account.id, codeFor(secret, -1)))!;
	expect(setup).not.toBeNull();
	expect(backupCodes).toHaveLength(10);
	return { account, secret, backupCodes };
}

/** The TOTP code for the current time step, or one `offset` steps away. */
const codeFor = (secret: Uint8Array, offset = 0) =>
	generateHOTP(secret, BigInt(mfa.currentTotpCounter() + offset), mfa.TOTP_DIGITS);

async function signInWithPassword(email: string) {
	return run(loginWithPassword, {
		url: 'http://localhost:5173/login/password?/loginWithPassword',
		superform: { email, password: VERIFIER }
	});
}

beforeEach(() => vi.mocked(trySendMfaAlertEmail).mockClear());

describe('signing in with two-factor authentication on', () => {
	test('the password creates no session and returns no key material', async () => {
		const { account } = await createMfaUser();

		const { result, jar } = await signInWithPassword(account.email);

		expect(result).toMatchObject({ mfaRequired: true, redirect: '/login/mfa' });
		expect(result).not.toHaveProperty('keyStore');
		expect(await sessionsOf(account.id)).toHaveLength(0);
		expect(jar.has(mfa.MFA_CHALLENGE_COOKIE)).toBe(true);
		// The challenge is not a session: nothing that reads sessions can mistake it for one.
		const { validateSessionToken } = await import('$lib/server/auth');
		expect((await validateSessionToken(jar.get(mfa.MFA_CHALLENGE_COOKIE)!)).user).toBeNull();
	});

	test('a valid code creates the session and returns the key store', async () => {
		const { account, secret } = await createMfaUser();
		const { jar } = await signInWithPassword(account.email);

		const { result } = await run(mfaActions.verifyMfa, { jar, form: { code: codeFor(secret, 1) } });

		expect(result).toMatchObject({
			redirect: '/account/secrets',
			userId: account.id,
			keyStore: { encryptedMasterKey: 'wrapped-master-key' }
		});
		expect(await sessionsOf(account.id)).toHaveLength(1);
		expect(await db.select().from(mfaChallenge)).toHaveLength(0);
	});

	test('a code cannot be used twice', async () => {
		const { account, secret } = await createMfaUser();
		const code = codeFor(secret, 1);

		const first = await signInWithPassword(account.email);
		await run(mfaActions.verifyMfa, { jar: first.jar, form: { code } });

		const second = await signInWithPassword(account.email);
		const { result } = await run(mfaActions.verifyMfa, { jar: second.jar, form: { code } });

		expect(result).toMatchObject({ status: 401 });
		expect(await sessionsOf(account.id)).toHaveLength(1);
	});

	test('a challenge allows five attempts, then the sign-in starts over', async () => {
		const { account, secret } = await createMfaUser();
		const { jar } = await signInWithPassword(account.email);

		for (let i = 0; i < mfa.MAX_CHALLENGE_ATTEMPTS; i++) {
			const { result } = await run(mfaActions.verifyMfa, { jar, form: { code: '000000' } });
			expect(failureData(result)?.restart).toBeFalsy();
		}
		const { result } = await run(mfaActions.verifyMfa, { jar, form: { code: codeFor(secret) } });

		expect(failureData(result)?.restart).toBe(true);
		expect(await sessionsOf(account.id)).toHaveLength(0);
	});

	test('concurrent wrong codes cannot exceed the attempt limit', async () => {
		const { account } = await createMfaUser();
		const { jar } = await signInWithPassword(account.email);
		const [challenge] = await db.select().from(mfaChallenge);

		const reserved = await Promise.all(
			Array.from({ length: 20 }, () => mfa.reserveChallengeAttempt(challenge.id))
		);

		expect(reserved.filter(Boolean)).toHaveLength(mfa.MAX_CHALLENGE_ATTEMPTS);
		expect(jar.size).toBeGreaterThan(0);
	});

	test('wrong codes across sign-ins lock the account and email the user', async () => {
		const { account, secret } = await createMfaUser();

		for (let i = 0; i < mfa.LOCK_THRESHOLD; i++) {
			await mfa.verifySecondFactor(account.id, '000000');
		}

		const result = await mfa.verifySecondFactor(account.id, codeFor(secret, 1));
		expect(result.status).toBe('locked');

		const { jar } = await signInWithPassword(account.email);
		const attempt = await run(mfaActions.verifyMfa, { jar, form: { code: '000000' } });
		expect(failureData(attempt.result)?.error).toMatch(/locked/i);
		expect(await sessionsOf(account.id)).toHaveLength(0);
	});

	test('a backup code works once and the user is emailed', async () => {
		const { account, backupCodes } = await createMfaUser();
		const code = backupCodes[0].toLowerCase();

		const first = await signInWithPassword(account.email);
		const ok = await run(mfaActions.verifyMfa, { jar: first.jar, form: { code } });
		expect(ok.result).toMatchObject({ userId: account.id });
		expect(trySendMfaAlertEmail).toHaveBeenCalledWith(account.email, 'backup_code_used', 9);

		const second = await signInWithPassword(account.email);
		const again = await run(mfaActions.verifyMfa, { jar: second.jar, form: { code } });
		expect(again.result).toMatchObject({ status: 401 });
	});

	test('the email code is only a first factor', async () => {
		const { account } = await createMfaUser();
		const { createSession } = await import('$lib/server/auth');
		const { event } = makeEvent<RequestEvent>();

		// verifyEmailVerificationCode, Google and invite links all sign in through createSession.
		expect(await createSession(event, account.id, { next: '/recover-encryption' })).toEqual({
			mfaRequired: true
		});
		expect(await sessionsOf(account.id)).toHaveLength(0);
		const [challenge] = await db.select().from(mfaChallenge);
		expect(challenge).toMatchObject({ next: '/recover-encryption', passwordVerified: false });
	});

	test('cancelling removes the pending sign-in', async () => {
		const { account } = await createMfaUser();
		const { jar } = await signInWithPassword(account.email);

		const { result } = await run(mfaActions.cancelMfa, { jar, form: {} });

		expect(result).toMatchObject({ status: 303 });
		expect(await db.select().from(mfaChallenge)).toHaveLength(0);
	});
});

describe('managing two-factor authentication', () => {
	test('setup needs the password', async () => {
		const account = await createUser({ passwordHash: await scryptHash(VERIFIER), authVersion: 2 });

		const { result } = await run(mfaActions.startMfaSetup, {
			form: { password: 'b'.repeat(64) },
			locals: { user: sessionUser(account) }
		});

		expect(result).toMatchObject({ status: 400 });
		expect(await db.select().from(userMfa)).toHaveLength(0);
	});

	test('setup cannot replace the active secret', async () => {
		const { account } = await createMfaUser();
		const [before] = await db.select().from(userMfa);

		expect(await mfa.startMfaSetup(account.id, account.email)).toBeNull();

		const [after] = await db.select().from(userMfa);
		expect(after.encryptedSecret).toBe(before.encryptedSecret);
	});

	test('turning it on signs out other sessions', async () => {
		const account = await createUser({ passwordHash: await scryptHash(VERIFIER), authVersion: 2 });
		await db.insert(session).values([
			{ id: 'current', userId: account.id, expiresAt: new Date(Date.now() + 1e9) },
			{ id: 'other', userId: account.id, expiresAt: new Date(Date.now() + 1e9) }
		]);
		const locals = {
			user: sessionUser(account),
			session: { id: 'current', userId: account.id, expiresAt: new Date(Date.now() + 1e9) }
		};
		const start = await run(mfaActions.startMfaSetup, { form: { password: VERIFIER }, locals });
		expect(start.result).toHaveProperty('setup');
		const [row] = await db.select().from(userMfa);
		const secret = await mfa.decryptTotpSecret(account.id, row.encryptedSecret);

		const { result } = await run(mfaActions.confirmMfaSetup, {
			form: { code: codeFor(secret) },
			locals
		});

		expect(result).toHaveProperty('backupCodes');
		expect((await sessionsOf(account.id)).map((s) => s.id)).toEqual(['current']);
		expect(trySendMfaAlertEmail).toHaveBeenCalledWith(account.email, 'enabled');
	});

	test('turning it off needs the password and a code', async () => {
		const { account, secret } = await createMfaUser();
		const locals = { user: { ...sessionUser(account), mfaEnabled: true } };

		const noCode = await run(mfaActions.disableMfa, {
			form: { password: VERIFIER, code: '000000' },
			locals
		});
		expect(noCode.result).toMatchObject({ status: 400 });

		const ok = await run(mfaActions.disableMfa, {
			form: { password: VERIFIER, code: codeFor(secret, 1) },
			locals
		});
		expect(ok.result).toEqual({ disabled: true });
		expect(await db.select().from(userMfa)).toHaveLength(0);
		expect(await db.select().from(userMfaBackupCode)).toHaveLength(0);
	});
});

describe('organizations requiring two-factor authentication', () => {
	test('an owner must have it on to require it', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }]);

		const { result } = await run(mfaActions.setOrganizationRequireMfa, {
			form: { requireMfa: 'true' },
			params: { orgId: org.id },
			locals: { user: sessionUser(owner) }
		});

		expect(result).toMatchObject({ status: 400 });
	});

	test('a member cannot change it', async () => {
		const { account } = await createMfaUser();
		const org = await createOrganization([{ userId: account.id, role: MembershipRole.MEMBER }]);

		const { result } = await run(mfaActions.setOrganizationRequireMfa, {
			form: { requireMfa: 'true' },
			params: { orgId: org.id },
			locals: { user: sessionUser(account) }
		});

		expect(result).toMatchObject({ status: 403 });
		const [row] = await db.select().from(organization).where(eq(organization.id, org.id));
		expect(row.requireMfa).toBe(false);
	});

	test('members without it are limited to setup, and their API keys stop working', async () => {
		const { account: owner } = await createMfaUser();
		const member = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: member.id, role: MembershipRole.MEMBER }
		]);

		const toggled = await run(mfaActions.setOrganizationRequireMfa, {
			form: { requireMfa: 'true' },
			params: { orgId: org.id },
			locals: { user: sessionUser(owner) }
		});
		expect(toggled.result).toEqual({ requireMfa: true });

		// The session sees the requirement.
		await db
			.insert(session)
			.values({ id: 'm', userId: member.id, expiresAt: new Date(Date.now() + 1e9) });
		const { sha256Hash } = await import('@scrt-link/core');
		const token = 'member-session-token';
		await db
			.update(session)
			.set({ id: await sha256Hash(token) })
			.where(eq(session.id, 'm'));
		const { validateSessionToken } = await import('$lib/server/auth');
		const validated = await validateSessionToken(token);
		expect(validated.user?.mfaSetupRequired).toBe(true);

		// Actions and endpoints are refused; the setup page is not.
		const resolve = vi.fn(async () => new Response('ok'));
		const blocked = await handleMfaRequirement({
			event: makeEvent<RequestEvent>({
				url: 'http://localhost:5173/account?/createAPIToken',
				method: 'POST',
				locals: { user: validated.user }
			}).event,
			resolve
		});
		expect(blocked.status).toBe(403);
		const allowed = await handleMfaRequirement({
			event: makeEvent<RequestEvent>({
				url: 'http://localhost:5173/account/profile?/startMfaSetup',
				method: 'POST',
				locals: { user: validated.user }
			}).event,
			resolve
		});
		expect(allowed.status).toBe(200);

		// The member's API key stops working.
		await db.insert(apiKey).values({ key: 'member-key', userId: member.id });
		const response = await secretsApi.POST(
			makeEvent<Parameters<typeof secretsApi.POST>[0]>({
				url: 'http://localhost:5173/api/v1/secrets',
				method: 'POST',
				headers: { authorization: 'Bearer member-key' },
				json: {}
			}).event
		);
		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({ error: expect.stringMatching(/two-factor/) });

		// The owner (enrolled) is unaffected; the member can't turn it off once enrolled either.
		expect(await mfa.isMfaRequiredButMissing(owner.id)).toBe(false);
		expect(await mfa.isMfaRequiredButMissing(member.id)).toBe(true);
	});

	test('a member of a requiring organization cannot turn it off', async () => {
		const { account, secret } = await createMfaUser();
		await createOrganization([{ userId: account.id, role: MembershipRole.MEMBER }], {
			requireMfa: true
		});

		const { result } = await run(mfaActions.disableMfa, {
			form: { password: VERIFIER, code: codeFor(secret, 1) },
			locals: { user: sessionUser(account) }
		});

		expect(result).toMatchObject({ status: 403 });
		const enabled = await db
			.select()
			.from(userMfa)
			.where(and(eq(userMfa.userId, account.id), isNull(userMfa.lockedUntil)));
		expect(enabled).toHaveLength(1);
	});
});

test('user rows are untouched by sign-in attempts that stop at the second factor', async () => {
	const { account } = await createMfaUser();
	await signInWithPassword(account.email);
	const [row] = await db.select().from(userTable).where(eq(userTable.id, account.id));
	// lastLoginAt and the sign-in audit event are recorded only once a session exists.
	expect(row.lastLoginAt).toBeNull();
});
