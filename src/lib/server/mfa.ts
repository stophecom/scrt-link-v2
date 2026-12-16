/**
 * Two-factor authentication with TOTP (RFC 6238) and single-use backup codes.
 *
 * Sign-in: a first factor (password, email code, Google, invite) that finds MFA on
 * does not create a session. It creates an `mfa_challenge` row with its own cookie;
 * `/login/mfa` turns it into a session once a code is accepted. Nothing that reads
 * sessions can mistake a challenge for one.
 *
 * Brute force: each challenge allows MAX_CHALLENGE_ATTEMPTS codes; across challenges
 * the user locks after LOCK_THRESHOLD wrong codes, for longer each time, until a code
 * is accepted. Counters are reserved atomically in SQL before a code is checked.
 */
import { sha256Hash } from '@scrt-link/core';
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { renderSVG } from 'uqr';

import { generateBase64Token } from '#lib/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import * as table from '#lib/server/db/schema.ts';
import { revokeUserGrants } from '#lib/server/oauth.ts';
import { createTOTPKeyURI, encodeBase32, totpCounter, verifyHOTP } from '#lib/server/totp.ts';
import { dev } from '$app/env';
import { MFA_ENCRYPTION_KEY } from '$app/env/private';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
const TOTP_ISSUER = 'scrt.link';
const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_LENGTH = 10;

export const MAX_CHALLENGE_ATTEMPTS = 5;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const LOCK_THRESHOLD = 10;
const LOCK_STEP = 5;
const LOCK_BASE_MS = 15 * 60 * 1000;
const LOCK_MAX_MS = 24 * 60 * 60 * 1000;

export const MFA_CHALLENGE_COOKIE = 'mfa-challenge';

// --- Secret encryption (AES-256-GCM, server key) ---

const CIPHERTEXT_VERSION = 'v1';

let cachedKey: { raw: string; key: CryptoKey } | null = null;

// Buffer.from(…, 'base64') skips characters it doesn't know; a misconfigured key or a
// mangled row should fail loudly instead, as it did with @oslojs/encoding.
function decodeBase64Strict(encoded: string): Uint8Array<ArrayBuffer> {
	const bytes = Buffer.from(encoded, 'base64');
	if (bytes.toString('base64') !== encoded) throw new Error('Invalid base64.');
	return Uint8Array.from(bytes);
}

async function getEncryptionKey(): Promise<CryptoKey> {
	const raw = MFA_ENCRYPTION_KEY;
	if (!raw) {
		throw new Error('MFA_ENCRYPTION_KEY is not set (32 random bytes, base64). See .env.example.');
	}
	if (cachedKey?.raw === raw) return cachedKey.key;
	const bytes = decodeBase64Strict(raw);
	if (bytes.byteLength !== 32) {
		throw new Error('MFA_ENCRYPTION_KEY must be 32 bytes, base64-encoded.');
	}
	const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
	cachedKey = { raw, key };
	return key;
}

// The ciphertext is bound to its user: a row copied to another user doesn't decrypt.
const additionalData = (userId: string) => new TextEncoder().encode(`totp:v1:${userId}`);

export async function encryptTotpSecret(userId: string, secret: Uint8Array): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: additionalData(userId) },
		await getEncryptionKey(),
		new Uint8Array(secret)
	);
	const out = new Uint8Array(iv.byteLength + ciphertext.byteLength);
	out.set(iv, 0);
	out.set(new Uint8Array(ciphertext), iv.byteLength);
	return `${CIPHERTEXT_VERSION}:${Buffer.from(out).toString('base64')}`;
}

export async function decryptTotpSecret(userId: string, stored: string): Promise<Uint8Array> {
	const [version, payload] = stored.split(':');
	if (version !== CIPHERTEXT_VERSION || !payload) {
		throw new Error('Unknown TOTP secret format.');
	}
	const bytes = decodeBase64Strict(payload);
	const plaintext = await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: additionalData(userId) },
		await getEncryptionKey(),
		bytes.slice(12)
	);
	return new Uint8Array(plaintext);
}

// --- TOTP ---

export const currentTotpCounter = (now = Date.now()) => totpCounter(TOTP_PERIOD_SECONDS, now);

/**
 * The time step a code belongs to, if it is valid for the current step or one either
 * side (clock drift) and later than `lastUsedCounter` (so a code is never used twice).
 */
export function matchTotpCounter(
	secret: Uint8Array,
	code: string,
	lastUsedCounter: number,
	now = Date.now()
): number | null {
	const current = currentTotpCounter(now);
	let matched: number | null = null;
	// Check every candidate, without stopping early, so timing doesn't reveal which matched.
	for (const counter of [current - 1, current, current + 1]) {
		const valid = verifyHOTP(secret, counter, TOTP_DIGITS, code);
		if (valid && counter > lastUsedCounter && matched === null) matched = counter;
	}
	return matched;
}

export const isTotpCodeFormat = (input: string) => /^\d{6}$/.test(input);

// --- Backup codes ---

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 10 Crockford base32 characters (50 bits), shown as XXXXX-XXXXX. */
export function generateBackupCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(BACKUP_CODE_LENGTH));
	const chars = Array.from(bytes, (byte) => CROCKFORD[byte & 31]).join('');
	return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** Uppercase, no separators; Crockford's look-alikes (O, I, L) read as 0 and 1. */
export function normalizeBackupCode(input: string): string {
	return input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

const hashBackupCode = (code: string) => sha256Hash(`mfa-backup:${normalizeBackupCode(code)}`);

// --- Lockout ---

/** Lock length once `failedAttempts` wrong codes have been entered; null below the threshold. */
export function lockDurationMs(failedAttempts: number): number | null {
	if (failedAttempts < LOCK_THRESHOLD) return null;
	// Every LOCK_STEP further failures doubles the lock: 15 min, 30 min, 1 h, ... up to 24 h.
	const doublings = Math.floor((failedAttempts - LOCK_THRESHOLD) / LOCK_STEP);
	return Math.min(LOCK_BASE_MS * 2 ** doublings, LOCK_MAX_MS);
}

// --- Queries ---

export async function getMfaStatus(userId: string) {
	const [row] = await db
		.select({ enabledAt: table.userMfa.enabledAt })
		.from(table.userMfa)
		.where(eq(table.userMfa.userId, userId));
	const enabled = !!row?.enabledAt;
	const backupCodesLeft = enabled
		? await db.$count(
				table.userMfaBackupCode,
				and(eq(table.userMfaBackupCode.userId, userId), isNull(table.userMfaBackupCode.usedAt))
			)
		: 0;
	return { enabled, enabledAt: row?.enabledAt ?? null, backupCodesLeft };
}

export async function isMfaEnabled(userId: string): Promise<boolean> {
	const [row] = await db
		.select({ userId: table.userMfa.userId })
		.from(table.userMfa)
		.where(and(eq(table.userMfa.userId, userId), isNotNull(table.userMfa.enabledAt)));
	return !!row;
}

/** True when the user belongs to an organization that requires MFA and hasn't turned it on. */
export async function isMfaRequiredButMissing(userId: string): Promise<boolean> {
	const [row] = await db
		.select({ userId: table.membership.userId })
		.from(table.membership)
		.innerJoin(table.organization, eq(table.organization.id, table.membership.organizationId))
		.leftJoin(
			table.userMfa,
			and(eq(table.userMfa.userId, table.membership.userId), isNotNull(table.userMfa.enabledAt))
		)
		.where(
			and(
				eq(table.membership.userId, userId),
				eq(table.organization.requireMfa, true),
				isNull(table.userMfa.userId)
			)
		)
		.limit(1);
	return !!row;
}

/** Organizations the user belongs to that require MFA (their names), e.g. to explain why it can't be turned off. */
export async function getOrganizationsRequiringMfa(userId: string) {
	return db
		.select({ id: table.organization.id, name: table.organization.name })
		.from(table.membership)
		.innerJoin(table.organization, eq(table.organization.id, table.membership.organizationId))
		.where(and(eq(table.membership.userId, userId), eq(table.organization.requireMfa, true)));
}

// --- Setup ---

export type MfaSetup = { secret: string; uri: string; qrCodeSvg: string };

/**
 * Starts (or restarts) setup with a new secret. Refused while MFA is on: the active
 * secret is only ever replaced by turning MFA off (password + code) and on again.
 */
export async function startMfaSetup(userId: string, email: string): Promise<MfaSetup | null> {
	const secret = crypto.getRandomValues(new Uint8Array(20));
	const encryptedSecret = await encryptTotpSecret(userId, secret);

	const [row] = await db
		.insert(table.userMfa)
		.values({ userId, encryptedSecret })
		.onConflictDoUpdate({
			target: table.userMfa.userId,
			set: { encryptedSecret, lastUsedCounter: 0, createdAt: new Date() },
			setWhere: isNull(table.userMfa.enabledAt)
		})
		.returning({ userId: table.userMfa.userId });
	if (!row) return null;

	const uri = createTOTPKeyURI(TOTP_ISSUER, email, secret, TOTP_PERIOD_SECONDS, TOTP_DIGITS);
	return {
		secret: encodeBase32(secret).replace(/(.{4})(?=.)/g, '$1 '),
		uri,
		qrCodeSvg: renderSVG(uri, { border: 1 })
	};
}

/** Confirms setup with a first code. Returns the backup codes (shown once), or null for a wrong code. */
export async function confirmMfaSetup(userId: string, code: string): Promise<string[] | null> {
	const [row] = await db
		.select()
		.from(table.userMfa)
		.where(and(eq(table.userMfa.userId, userId), isNull(table.userMfa.enabledAt)));
	if (!row || !isTotpCodeFormat(code)) return null;

	const secret = await decryptTotpSecret(userId, row.encryptedSecret);
	const counter = matchTotpCounter(secret, code, row.lastUsedCounter);
	if (counter === null) return null;

	return db.transaction(async (tx) => {
		const [enabled] = await tx
			.update(table.userMfa)
			.set({
				enabledAt: new Date(),
				lastUsedCounter: counter,
				failedAttempts: 0,
				lockedUntil: null
			})
			.where(and(eq(table.userMfa.userId, userId), isNull(table.userMfa.enabledAt)))
			.returning({ userId: table.userMfa.userId });
		if (!enabled) return null;
		return replaceBackupCodes(userId, tx);
	});
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function replaceBackupCodes(userId: string, tx: Tx | typeof db = db): Promise<string[]> {
	const codes = Array.from({ length: BACKUP_CODE_COUNT }, generateBackupCode);
	await tx.delete(table.userMfaBackupCode).where(eq(table.userMfaBackupCode.userId, userId));
	await tx
		.insert(table.userMfaBackupCode)
		.values(
			await Promise.all(
				codes.map(async (code) => ({ userId, codeHash: await hashBackupCode(code) }))
			)
		);
	return codes;
}

export async function regenerateBackupCodes(userId: string): Promise<string[]> {
	return db.transaction((tx) => replaceBackupCodes(userId, tx));
}

export async function disableMfa(userId: string) {
	await db.transaction(async (tx) => {
		await tx.delete(table.userMfaBackupCode).where(eq(table.userMfaBackupCode.userId, userId));
		await tx.delete(table.userMfa).where(eq(table.userMfa.userId, userId));
		await tx.delete(table.mfaChallenge).where(eq(table.mfaChallenge.userId, userId));
	});
}

// --- Verification ---

export type VerifyResult =
	| {
			status: 'valid';
			method: 'totp' | 'backup_code';
			backupCodesLeft?: number;
	  }
	| { status: 'invalid'; lockedNow: boolean }
	| { status: 'locked'; lockedUntil: Date }
	| { status: 'not_enabled' };

/**
 * Checks a TOTP or backup code for a user with MFA on, with replay protection and the
 * per-user lockout. Used for sign-in and for confirming sensitive changes.
 */
export async function verifySecondFactor(userId: string, input: string): Promise<VerifyResult> {
	const [row] = await db
		.select()
		.from(table.userMfa)
		.where(and(eq(table.userMfa.userId, userId), isNotNull(table.userMfa.enabledAt)));
	if (!row) return { status: 'not_enabled' };

	if (row.lockedUntil && row.lockedUntil > new Date()) {
		return { status: 'locked', lockedUntil: row.lockedUntil };
	}

	const code = input.trim();

	if (isTotpCodeFormat(code)) {
		const secret = await decryptTotpSecret(userId, row.encryptedSecret);
		const counter = matchTotpCounter(secret, code, row.lastUsedCounter);
		if (counter !== null) {
			// Claim the step atomically: of two requests with the same code, one wins.
			const [claimed] = await db
				.update(table.userMfa)
				.set({ lastUsedCounter: counter, failedAttempts: 0, lockedUntil: null })
				.where(
					and(
						eq(table.userMfa.userId, userId),
						sql`${table.userMfa.lastUsedCounter} < ${counter}`,
						sql`(${table.userMfa.lockedUntil} IS NULL OR ${table.userMfa.lockedUntil} <= now())`
					)
				)
				.returning({ userId: table.userMfa.userId });
			if (claimed) return { status: 'valid', method: 'totp' };
		}
	} else {
		const normalized = normalizeBackupCode(code);
		if (normalized.length === BACKUP_CODE_LENGTH) {
			const [used] = await db
				.update(table.userMfaBackupCode)
				.set({ usedAt: new Date() })
				.where(
					and(
						eq(table.userMfaBackupCode.userId, userId),
						eq(table.userMfaBackupCode.codeHash, await hashBackupCode(normalized)),
						isNull(table.userMfaBackupCode.usedAt)
					)
				)
				.returning({ id: table.userMfaBackupCode.id });
			if (used) {
				await db
					.update(table.userMfa)
					.set({ failedAttempts: 0, lockedUntil: null })
					.where(eq(table.userMfa.userId, userId));
				const backupCodesLeft = await db.$count(
					table.userMfaBackupCode,
					and(eq(table.userMfaBackupCode.userId, userId), isNull(table.userMfaBackupCode.usedAt))
				);
				return { status: 'valid', method: 'backup_code', backupCodesLeft };
			}
		}
	}

	return recordFailure(userId);
}

async function recordFailure(userId: string): Promise<VerifyResult> {
	const [updated] = await db
		.update(table.userMfa)
		.set({ failedAttempts: sql`${table.userMfa.failedAttempts} + 1` })
		.where(eq(table.userMfa.userId, userId))
		.returning({ failedAttempts: table.userMfa.failedAttempts });
	const lockMs = updated ? lockDurationMs(updated.failedAttempts) : null;
	// Lock at the threshold and at every LOCK_STEP failures after it.
	const lockedNow = lockMs !== null && (updated!.failedAttempts - LOCK_THRESHOLD) % LOCK_STEP === 0;
	if (lockedNow) {
		await db
			.update(table.userMfa)
			.set({ lockedUntil: new Date(Date.now() + lockMs) })
			.where(eq(table.userMfa.userId, userId));
	}
	return { status: 'invalid', lockedNow };
}

// --- Sign-in challenge ---

function challengeCookieOptions(expires: Date) {
	return {
		path: '/',
		httpOnly: true,
		secure: !dev,
		// lax: the Google sign-in reaches /login/mfa by a redirect that started on google.com.
		sameSite: 'lax' as const,
		expires
	};
}

/** `next` is where the sign-in continues; only server-chosen, same-site paths are kept. */
export const safeNextPath = (next: string) => (/^\/(?![/\\])/.test(next) ? next : '/account');

export async function createMfaChallenge(
	event: RequestEvent,
	userId: string,
	next: string,
	passwordVerified = false
) {
	const token = generateBase64Token();
	const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
	await db.insert(table.mfaChallenge).values({
		id: await sha256Hash(token),
		userId,
		next: safeNextPath(next),
		passwordVerified,
		expiresAt
	});
	event.cookies.set(MFA_CHALLENGE_COOKIE, token, challengeCookieOptions(expiresAt));
}

/** The pending sign-in of this browser, if any and not expired. */
export async function getMfaChallenge(event: RequestEvent) {
	const token = event.cookies.get(MFA_CHALLENGE_COOKIE);
	if (!token) return null;
	const [row] = await db
		.select({
			id: table.mfaChallenge.id,
			userId: table.mfaChallenge.userId,
			next: table.mfaChallenge.next,
			passwordVerified: table.mfaChallenge.passwordVerified,
			attempts: table.mfaChallenge.attempts,
			email: table.user.email
		})
		.from(table.mfaChallenge)
		.innerJoin(table.user, eq(table.user.id, table.mfaChallenge.userId))
		.where(
			and(
				eq(table.mfaChallenge.id, await sha256Hash(token)),
				gt(table.mfaChallenge.expiresAt, new Date())
			)
		);
	return row ?? null;
}

/** Reserves one attempt on the challenge; false once all are used (the challenge is then gone). */
export async function reserveChallengeAttempt(challengeId: string): Promise<boolean> {
	const [row] = await db
		.update(table.mfaChallenge)
		.set({ attempts: sql`${table.mfaChallenge.attempts} + 1` })
		.where(
			and(
				eq(table.mfaChallenge.id, challengeId),
				sql`${table.mfaChallenge.attempts} < ${MAX_CHALLENGE_ATTEMPTS}`,
				gt(table.mfaChallenge.expiresAt, new Date())
			)
		)
		.returning({ attempts: table.mfaChallenge.attempts });
	if (!row) {
		await db.delete(table.mfaChallenge).where(eq(table.mfaChallenge.id, challengeId));
		return false;
	}
	return true;
}

/** Consumes the challenge (once: of two concurrent successes, only one gets it). */
export async function consumeMfaChallenge(event: RequestEvent, challengeId: string) {
	const [row] = await db
		.delete(table.mfaChallenge)
		.where(eq(table.mfaChallenge.id, challengeId))
		.returning({
			userId: table.mfaChallenge.userId,
			next: table.mfaChallenge.next,
			passwordVerified: table.mfaChallenge.passwordVerified
		});
	clearMfaChallengeCookie(event);
	return row ?? null;
}

export async function cancelMfaChallenge(event: RequestEvent) {
	const token = event.cookies.get(MFA_CHALLENGE_COOKIE);
	if (token) {
		await db.delete(table.mfaChallenge).where(eq(table.mfaChallenge.id, await sha256Hash(token)));
	}
	clearMfaChallengeCookie(event);
}

export function clearMfaChallengeCookie(event: RequestEvent) {
	event.cookies.delete(MFA_CHALLENGE_COOKIE, { path: '/' });
}

/** Signs the user out everywhere else: other sessions, pending sign-ins and connected MCP clients. */
export async function revokeOtherSessions(userId: string, keepSessionId?: string) {
	await db
		.delete(table.session)
		.where(
			keepSessionId
				? and(eq(table.session.userId, userId), ne(table.session.id, keepSessionId))
				: eq(table.session.userId, userId)
		);
	await db.delete(table.mfaChallenge).where(eq(table.mfaChallenge.userId, userId));
	// A client connected by whoever was signed in elsewhere must not outlive that session.
	await revokeUserGrants(userId);
}

/** Members of an organization and whether each has two-factor authentication on. */
export async function getOrganizationMfaOverview(organizationId: string) {
	return db
		.select({
			userId: table.user.id,
			email: table.user.email,
			name: table.user.name,
			mfaEnabled: sql<boolean>`${table.userMfa.enabledAt} IS NOT NULL`
		})
		.from(table.membership)
		.innerJoin(table.user, eq(table.user.id, table.membership.userId))
		.leftJoin(table.userMfa, eq(table.userMfa.userId, table.user.id))
		.where(eq(table.membership.organizationId, organizationId))
		.orderBy(table.user.email);
}
