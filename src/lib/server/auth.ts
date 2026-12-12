import { sha256Hash } from '@scrt-link/core';
import type { RequestEvent } from '@sveltejs/kit';
import { Google } from 'arctic';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { getBaseUrl } from '#lib/constants.ts';
import { generateBase64Token } from '#lib/crypto.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { ThemeOptions, TierOptions } from '#lib/data/enums.ts';
import {
	auditRequestContext,
	getOrganizationIdsForMember,
	tryRecordAuditEvents
} from '#lib/server/audit.ts';
import { syncContact } from '#lib/server/crm.ts';
import { db } from '#lib/server/db/index.ts';
import * as table from '#lib/server/db/schema.ts';
import { clearMfaChallengeCookie, createMfaChallenge, isMfaEnabled } from '#lib/server/mfa.ts';
import { effectiveTierFromMemberships } from '#lib/server/organization.ts';
import { dev } from '$app/env';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';

const DAY_IN_MS = 1000 * 60 * 60 * 24;

export const preferencesSchema = z
	.object({
		themeColor: z.nativeEnum(ThemeOptions).default(ThemeOptions.NAVY),
		// Set true on account creation, consumed the first time the account page shows
		// the welcome wizard. Existing accounts default to false, so they never see it.
		showWelcomeWizard: z.boolean().default(false)
	})
	.default({ themeColor: ThemeOptions.NAVY, showWelcomeWizard: false });

// Bumped to `-v2` to force every existing session to re-authenticate after the
// zero-knowledge auth-verifier change. On the next request the old `auth-session`
// cookie is ignored, so users log in again through `loginWithPassword`, which
// migrates their stored credential from authVersion 1 (hash of plaintext) to
// authVersion 2 (hash of the client-derived verifier). Without this, an
// already-authenticated v1 user could hit a password-verify endpoint (change
// password, recovery-key setup) that now sends the verifier and get a spurious
// "wrong password" error until their session expired.
export const sessionCookieName = 'auth-session-v2';

export type CreateSessionResult = { mfaRequired: boolean };

/**
 * Signs the user in after a first factor (password, email code, Google, invite).
 *
 * With two-factor authentication on, no session is created: a pending sign-in is
 * stored instead and the caller must send the user to `/login/mfa` (`mfaRequired`),
 * which continues to `next` once a code is accepted. A caller that ignores the result
 * leaves the user signed out, never signed in without the second factor.
 */
export async function createSession(
	event: RequestEvent,
	userId: string,
	options: { next?: string; passwordVerified?: boolean; secondFactorVerified?: boolean } = {}
): Promise<CreateSessionResult> {
	if (!options.secondFactorVerified && (await isMfaEnabled(userId))) {
		await createMfaChallenge(event, userId, options.next ?? '/account', options.passwordVerified);
		return { mfaRequired: true };
	}
	clearMfaChallengeCookie(event);

	const sessionToken = generateBase64Token();
	const hash = await sha256Hash(sessionToken);
	const sessionId = hash;
	const session = {
		id: sessionId,
		userId,
		expiresAt: new Date(Date.now() + DAY_IN_MS * 30)
	} satisfies table.Session;
	await db.insert(table.session).values(session);
	const [previous] = await db
		.select({ lastLoginAt: table.user.lastLoginAt })
		.from(table.user)
		.where(eq(table.user.id, userId));
	const [signedIn] = await db
		.update(table.user)
		.set({ lastLoginAt: new Date() })
		.where(eq(table.user.id, userId))
		.returning({ email: table.user.email });

	setSessionTokenCookie(event, sessionToken, session.expiresAt);

	// LAST_LOGIN is a date: one CRM sync per user and day is enough.
	const today = new Date().toISOString().slice(0, 10);
	if (signedIn && previous?.lastLoginAt?.toISOString().slice(0, 10) !== today) {
		await syncContact(userId);
	}

	// Sign-ins appear in the audit log of every organization the user belongs to.
	if (signedIn) {
		const organizationIds = await getOrganizationIdsForMember(userId);
		const context = auditRequestContext(event);
		await tryRecordAuditEvents(
			organizationIds.map((organizationId) => ({
				organizationId,
				action: AuditAction.MEMBER_SIGNED_IN,
				actor: { type: 'user', userId, email: signedIn.email },
				whiteLabelSiteId: event.locals.whiteLabelSite?.id,
				context
			}))
		);
	}

	return { mfaRequired: false };
}

/**
 * Looks up the session, its user and the user's organization tiers in one query: this
 * runs on every signed-in request, so each extra round trip to the database adds to
 * every page load and navigation.
 */
export async function validateSessionToken(token: string) {
	const sessionId = await sha256Hash(token);
	const rows = await db
		.select({
			// Adjust user table here to tweak returned data
			user: {
				id: table.user.id,
				name: table.user.name,
				email: table.user.email,
				googleId: table.user.googleId,
				stripeCustomerId: table.user.stripeCustomerId,
				role: table.user.role,
				subscriptionTier: table.user.subscriptionTier,
				picture: table.user.picture,
				preferences: table.user.preferences,
				encryptionEnabled: table.user.encryptionEnabled,
				marketingOptIn: table.user.marketingOptIn,
				marketingPromptedAt: table.user.marketingPromptedAt,
				hasPassword: sql<boolean>`${table.user.passwordHash} IS NOT NULL`.as('has_password'),
				mfaEnabled: sql<boolean>`${table.userMfa.enabledAt} IS NOT NULL`.as('mfa_enabled')
			},
			session: table.session,
			// One row per membership (or one row with nulls when the user has none).
			membership: {
				role: table.membership.role,
				subscriptionTier: table.organization.subscriptionTier,
				requireMfa: table.organization.requireMfa
			}
		})
		.from(table.session)
		.innerJoin(table.user, eq(table.session.userId, table.user.id))
		.leftJoin(table.userMfa, eq(table.userMfa.userId, table.user.id))
		.leftJoin(table.membership, eq(table.membership.userId, table.user.id))
		.leftJoin(table.organization, eq(table.membership.organizationId, table.organization.id))
		.where(eq(table.session.id, sessionId));

	const [result] = rows;
	if (!result) {
		return { session: null, user: null, effectiveTier: null };
	}
	const { session, user } = result;

	const sessionExpired = Date.now() >= session.expiresAt.getTime();
	if (sessionExpired) {
		await db.delete(table.session).where(eq(table.session.id, session.id));
		return { session: null, user: null, effectiveTier: null };
	}

	const renewSession = Date.now() >= session.expiresAt.getTime() - DAY_IN_MS * 15;
	if (renewSession) {
		session.expiresAt = new Date(Date.now() + DAY_IN_MS * 30);
		await db
			.update(table.session)
			.set({ expiresAt: session.expiresAt })
			.where(eq(table.session.id, session.id));
	}

	const memberships = rows.map((row) => row.membership).filter((membership) => membership !== null);
	const effectiveTier = effectiveTierFromMemberships(
		user.subscriptionTier ?? TierOptions.CONFIDENTIAL,
		memberships
	);

	return {
		session,
		user: {
			...user,
			preferences: preferencesSchema.parse(user.preferences || undefined),
			// An organization the user belongs to requires two-factor authentication and
			// the user hasn't turned it on: hooks.server.ts allows only the setup page.
			mfaSetupRequired: !user.mfaEnabled && memberships.some((membership) => membership.requireMfa)
		},
		effectiveTier
	};
}

export type SessionValidationResult = Awaited<ReturnType<typeof validateSessionToken>>;

export async function invalidateSession(sessionId: string) {
	await db.delete(table.session).where(eq(table.session.id, sessionId));
}

export function setSessionTokenCookie(event: RequestEvent, token: string, expiresAt: Date) {
	event.cookies.set(sessionCookieName, token, {
		expires: expiresAt,
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax'
	});
}

export function deleteSessionTokenCookie(event: RequestEvent) {
	event.cookies.delete(sessionCookieName, {
		path: '/'
	});
}

// OAuth Provider
export const google = new Google(
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	`${getBaseUrl()}/login/google/callback`
);
