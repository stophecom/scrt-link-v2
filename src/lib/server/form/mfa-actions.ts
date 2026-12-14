import { type Action, fail } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { formatDateTime, redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { auditRequestContext, recordAuditEvent, tryRecordAuditEvents } from '#lib/server/audit.ts';
import * as auth from '#lib/server/auth.ts';
import { PASSWORD_VERIFIED_COOKIE, setVerificationCookie } from '#lib/server/cookies.ts';
import { db } from '#lib/server/db/index.ts';
import { membership, organization, user as userTable } from '#lib/server/db/schema.ts';
import {
	cancelMfaChallenge,
	clearMfaChallengeCookie,
	confirmMfaSetup as confirmUserMfaSetup,
	consumeMfaChallenge,
	disableMfa as disableUserMfa,
	getMfaChallenge,
	getOrganizationsRequiringMfa,
	isMfaEnabled,
	regenerateBackupCodes,
	reserveChallengeAttempt,
	revokeOtherSessions,
	startMfaSetup as startUserMfaSetup,
	type VerifyResult,
	verifySecondFactor
} from '#lib/server/mfa.ts';
import { isRateLimited } from '#lib/server/rate-limit.ts';
import { trySendMfaAlertEmail } from '#lib/server/transactional-email.ts';
import { getUserEncryptionKeyStore, verifyUserPassword } from '#lib/server/user.ts';
import { isUserAllowedOnWhiteLabelSite } from '#lib/server/whiteLabelSite.ts';

// The client sends the auth verifier derived from the password, never the password.
const passwordField = z.string().min(1).max(255);
const codeField = z.string().trim().min(6).max(20);

const rateLimitedError = () => fail(429, { error: m.blue_this_raven_seek() });

async function readForm<T extends z.ZodRawShape>(request: Request, shape: T) {
	const data = Object.fromEntries(await request.formData());
	return z.object(shape).safeParse(data);
}

/** The message for a rejected code, and the alert email when it just locked the account. */
async function rejectedCodeError(result: VerifyResult, email: string) {
	if (result.status === 'locked') {
		return m.mfa_error_locked({ until: formatDateTime(result.lockedUntil) });
	}
	if (result.status === 'invalid' && result.lockedNow) {
		await trySendMfaAlertEmail(email, 'locked');
	}
	return m.mfa_error_invalid_code();
}

async function checkPassword(userId: string, password: string) {
	try {
		return await verifyUserPassword(userId, password);
	} catch {
		// No password set.
		return false;
	}
}

/** Records a member's MFA change in the audit log of every organization they belong to. */
async function auditMemberMfaChange(
	event: Parameters<Action>[0],
	user: { id: string; email: string },
	action: typeof AuditAction.MEMBER_MFA_ENABLED | typeof AuditAction.MEMBER_MFA_DISABLED
) {
	const memberships = await db
		.select({ organizationId: membership.organizationId })
		.from(membership)
		.where(eq(membership.userId, user.id));
	await tryRecordAuditEvents(
		memberships.map(({ organizationId }) => ({
			organizationId,
			action,
			actor: { type: 'user' as const, userId: user.id, email: user.email },
			target: { type: 'member', id: user.id, label: user.email },
			whiteLabelSiteId: event.locals.whiteLabelSite?.id,
			context: auditRequestContext(event)
		}))
	);
}

// ── Sign-in: second step ───────────────────────────────

/**
 * Second step of signing in: a TOTP or backup code turns the pending sign-in into a
 * session. With the password as first factor, the key store is returned only now,
 * so the client can unlock the master key with the password it kept in memory.
 */
export const verifyMfa: Action = async (event) => {
	const challenge = await getMfaChallenge(event);
	if (!challenge) {
		clearMfaChallengeCookie(event);
		return fail(401, { error: m.mfa_error_expired(), restart: true });
	}

	if (await isRateLimited(event)) return rateLimitedError();

	const parsed = await readForm(event.request, { code: codeField });
	if (!parsed.success) return fail(400, { error: m.mfa_error_invalid_code() });

	// A branded site only admits its own people; checked again before the session exists.
	if (
		event.locals.whiteLabelSite &&
		!(await isUserAllowedOnWhiteLabelSite(event.locals.whiteLabelSite, challenge.userId))
	) {
		await cancelMfaChallenge(event);
		return fail(403, { error: m.mfa_error_expired(), restart: true });
	}

	if (!(await reserveChallengeAttempt(challenge.id))) {
		clearMfaChallengeCookie(event);
		return fail(401, { error: m.mfa_error_too_many_attempts(), restart: true });
	}

	const result = await verifySecondFactor(challenge.userId, parsed.data.code);

	if (result.status === 'not_enabled') {
		// MFA was turned off meanwhile; the first factor has to be repeated.
		await cancelMfaChallenge(event);
		return fail(401, { error: m.mfa_error_expired(), restart: true });
	}
	if (result.status !== 'valid') {
		return fail(401, { error: await rejectedCodeError(result, challenge.email) });
	}

	const consumed = await consumeMfaChallenge(event, challenge.id);
	if (!consumed) {
		return fail(401, { error: m.mfa_error_expired(), restart: true });
	}

	await auth.createSession(event, consumed.userId, { secondFactorVerified: true });

	if (result.method === 'backup_code') {
		await trySendMfaAlertEmail(challenge.email, 'backup_code_used', result.backupCodesLeft);
	}

	if (!consumed.passwordVerified) {
		return { redirect: consumed.next };
	}

	setVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, consumed.userId);
	const [account] = await db
		.select({ encryptionEnabled: userTable.encryptionEnabled })
		.from(userTable)
		.where(eq(userTable.id, consumed.userId));
	const keyStore = account?.encryptionEnabled
		? await getUserEncryptionKeyStore(consumed.userId)
		: null;

	return {
		redirect: consumed.next,
		userId: consumed.userId,
		passwordVerified: true,
		keyStore: keyStore
			? {
					pdkSalt: keyStore.pdkSalt,
					pdkIterations: keyStore.pdkIterations,
					encryptedMasterKey: keyStore.encryptedMasterKey
				}
			: null
	};
};

/** Abandons the pending sign-in. */
export const cancelMfa: Action = async (event) => {
	await cancelMfaChallenge(event);
	return redirectLocalized(303, '/login');
};

// ── Account settings ───────────────────────────────────

/** Step 1 of turning MFA on: confirm the password, get a new secret to scan. */
export const startMfaSetup: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');
	if (await isRateLimited(event)) return rateLimitedError();

	const parsed = await readForm(event.request, { password: passwordField });
	if (!parsed.success || !(await checkPassword(user.id, parsed.data.password))) {
		return fail(400, { error: m.petty_flaky_lynx_boil() });
	}

	const setup = await startUserMfaSetup(user.id, user.email);
	if (!setup) return fail(409, { error: m.mfa_error_already_enabled() });

	return { setup: { secret: setup.secret, qrCodeSvg: setup.qrCodeSvg } };
};

/** Step 2: the first code from the app turns MFA on; the backup codes are shown once. */
export const confirmMfaSetup: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');
	if (await isRateLimited(event)) return rateLimitedError();

	const parsed = await readForm(event.request, { code: codeField });
	if (!parsed.success) return fail(400, { error: m.mfa_error_invalid_code() });

	const backupCodes = await confirmUserMfaSetup(user.id, parsed.data.code);
	if (!backupCodes) return fail(400, { error: m.mfa_error_invalid_code() });

	// Anyone signed in elsewhere signed in without the second factor.
	await revokeOtherSessions(user.id, event.locals.session?.id);
	await trySendMfaAlertEmail(user.email, 'enabled');
	await auditMemberMfaChange(event, user, AuditAction.MEMBER_MFA_ENABLED);

	return { backupCodes };
};

/** Turning MFA off needs the password and a current code (or a backup code). */
export const disableMfa: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');
	if (await isRateLimited(event)) return rateLimitedError();

	const requiredBy = await getOrganizationsRequiringMfa(user.id);
	if (requiredBy.length) {
		return fail(403, {
			error: m.mfa_error_required_by_organization({
				organizations: requiredBy.map((org) => org.name).join(', ')
			})
		});
	}

	const parsed = await readForm(event.request, { password: passwordField, code: codeField });
	if (!parsed.success) return fail(400, { error: m.mfa_error_invalid_code() });
	if (!(await checkPassword(user.id, parsed.data.password))) {
		return fail(400, { error: m.petty_flaky_lynx_boil() });
	}

	const result = await verifySecondFactor(user.id, parsed.data.code);
	if (result.status !== 'valid') {
		return fail(400, { error: await rejectedCodeError(result, user.email) });
	}

	await disableUserMfa(user.id);
	await revokeOtherSessions(user.id, event.locals.session?.id);
	await trySendMfaAlertEmail(user.email, 'disabled');
	await auditMemberMfaChange(event, user, AuditAction.MEMBER_MFA_DISABLED);

	return { disabled: true };
};

/** New backup codes (the old ones stop working); needs a current code. */
export const regenerateMfaBackupCodes: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');
	if (await isRateLimited(event)) return rateLimitedError();

	const parsed = await readForm(event.request, { code: codeField });
	if (!parsed.success) return fail(400, { error: m.mfa_error_invalid_code() });

	const result = await verifySecondFactor(user.id, parsed.data.code);
	if (result.status !== 'valid') {
		return fail(400, { error: await rejectedCodeError(result, user.email) });
	}

	const backupCodes = await regenerateBackupCodes(user.id);
	await trySendMfaAlertEmail(user.email, 'backup_codes_regenerated');

	return { backupCodes };
};

// ── Organization ───────────────────────────────────────

/**
 * Owners and admins can require MFA of every member. To turn it on they must have it
 * on themselves, so they can't lock themselves out of the organization's settings.
 */
export const setOrganizationRequireMfa: Action = async (event) => {
	const user = event.locals.user;
	if (!user) return redirectLocalized(307, '/login');

	const organizationId = event.params.orgId;
	if (!organizationId) return fail(400, { error: 'Missing organization.' });

	const [org] = await db
		.select({ id: organization.id, name: organization.name, requireMfa: organization.requireMfa })
		.from(organization)
		.innerJoin(
			membership,
			and(
				eq(membership.organizationId, organization.id),
				eq(membership.userId, user.id),
				inArray(membership.role, [MembershipRole.OWNER, MembershipRole.ADMIN])
			)
		)
		.where(eq(organization.id, organizationId));
	if (!org) return fail(403, { error: m.mfa_error_org_permission() });

	const requireMfa = (await event.request.formData()).get('requireMfa') === 'true';
	if (requireMfa === org.requireMfa) return { requireMfa };

	if (requireMfa && !(await isMfaEnabled(user.id))) {
		return fail(400, { error: m.mfa_error_org_enable_yourself_first() });
	}

	await db.transaction(async (tx) => {
		await tx.update(organization).set({ requireMfa }).where(eq(organization.id, org.id));
		await recordAuditEvent(
			{
				organizationId: org.id,
				action: requireMfa
					? AuditAction.ORGANIZATION_MFA_REQUIRED
					: AuditAction.ORGANIZATION_MFA_NOT_REQUIRED,
				actor: { type: 'user', userId: user.id, email: user.email },
				target: { type: 'organization', id: org.id, label: org.name },
				context: auditRequestContext(event)
			},
			tx
		);
	});

	return { requireMfa };
};
