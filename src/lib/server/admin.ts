// Platform administration (the /admin area): access checks, user search and
// user changes made by admins. Server only.
//
// Every load and action under /admin calls `requireAdmin`: the `-guard.ts` only
// runs through the hooks, and handlers can be reached without them (direct calls,
// tests), so the check lives next to the data it protects.

import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL, sql } from 'drizzle-orm';

import { AuditAction } from '#lib/data/audit.ts';
import { Role } from '#lib/data/enums.ts';

import { isUsableApiKey } from './api-keys';
import { type AuditRequestContext, recordAdminAuditEvent } from './audit';
import { db } from './db';
import {
	apiKey,
	membership,
	organization,
	secret,
	stats,
	user,
	userMfa,
	whiteLabelSite
} from './db/schema';

// --- Access ---

/** The signed-in admin, or a 404 for anyone else (the area isn't advertised). */
export const requireAdmin = (locals: App.Locals) => {
	const viewer = locals.user;
	if (!viewer || viewer.role !== Role.ADMIN) {
		error(404, 'Not found');
	}
	return viewer;
};

// --- User search ---

export const ADMIN_USERS_PAGE_SIZE = 25;

export type AdminUserFilters = {
	query?: string;
	role?: Role;
	page?: number;
};

/** Parses the users list's search params; unknown values fall back to defaults. */
export const parseAdminUserFilters = (params: URLSearchParams) => {
	const role = params.get('role');
	const page = Number.parseInt(params.get('page') ?? '1', 10);
	return {
		query: (params.get('q') ?? '').trim().slice(0, 200),
		role: role === Role.ADMIN || role === Role.USER ? role : undefined,
		page: Number.isFinite(page) && page > 0 ? page : 1
	} satisfies AdminUserFilters;
};

// `%` and `_` are wildcards in LIKE: a search for "a_b" must match only that text.
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Users matching a case-insensitive substring of email or name, newest first,
 * one page at a time. A null role counts as a normal user (the column's default).
 */
export const searchUsers = async ({ query, role, page = 1 }: AdminUserFilters) => {
	const conditions: SQL[] = [];
	if (query) {
		const pattern = `%${escapeLike(query)}%`;
		conditions.push(or(ilike(user.email, pattern), ilike(user.name, pattern))!);
	}
	if (role === Role.ADMIN) {
		conditions.push(eq(user.role, Role.ADMIN));
	} else if (role === Role.USER) {
		conditions.push(sql`${user.role} IS DISTINCT FROM ${Role.ADMIN}`);
	}
	const where = conditions.length ? and(...conditions) : undefined;

	const [rows, [{ total }]] = await Promise.all([
		db
			.select({
				id: user.id,
				email: user.email,
				name: user.name,
				role: user.role,
				subscriptionTier: user.subscriptionTier,
				emailVerified: user.emailVerified,
				lastLoginAt: user.lastLoginAt,
				createdAt: user.createdAt
			})
			.from(user)
			.where(where)
			.orderBy(desc(user.createdAt), user.id)
			.limit(ADMIN_USERS_PAGE_SIZE)
			.offset((page - 1) * ADMIN_USERS_PAGE_SIZE),
		db.select({ total: count() }).from(user).where(where)
	]);

	return {
		users: rows,
		total,
		page,
		pageCount: Math.max(1, Math.ceil(total / ADMIN_USERS_PAGE_SIZE))
	};
};

// --- User detail ---

/** Everything the user detail page shows. Counts only: never secret contents. */
export const getAdminUserDetail = async (userId: string) => {
	const [row] = await db
		.select({
			id: user.id,
			email: user.email,
			name: user.name,
			picture: user.picture,
			role: user.role,
			subscriptionTier: user.subscriptionTier,
			stripeCustomerId: user.stripeCustomerId,
			emailVerified: user.emailVerified,
			encryptionEnabled: user.encryptionEnabled,
			hasPassword: sql<boolean>`${user.passwordHash} IS NOT NULL`,
			hasGoogle: sql<boolean>`${user.googleId} IS NOT NULL`,
			marketingOptIn: user.marketingOptIn,
			lastLoginAt: user.lastLoginAt,
			createdAt: user.createdAt,
			mfaEnabledAt: userMfa.enabledAt
		})
		.from(user)
		.leftJoin(userMfa, eq(userMfa.userId, user.id))
		.where(eq(user.id, userId));

	if (!row) return null;

	const [memberships, [secrets], [lifetime], [apiKeys], whiteLabelSites] = await Promise.all([
		db
			.select({
				organizationId: organization.id,
				name: organization.name,
				role: membership.role,
				subscriptionTier: organization.subscriptionTier
			})
			.from(membership)
			.innerJoin(organization, eq(membership.organizationId, organization.id))
			.where(eq(membership.userId, userId))
			.orderBy(organization.name),
		db.select({ total: count() }).from(secret).where(eq(secret.userId, userId)),
		db
			.select({ secrets: stats.totalSecrets, secretRequests: stats.totalSecretRequests })
			.from(stats)
			.where(eq(stats.userId, userId)),
		db
			.select({ total: count() })
			.from(apiKey)
			.where(and(eq(apiKey.userId, userId), isUsableApiKey())),
		db
			.select({
				id: whiteLabelSite.id,
				name: whiteLabelSite.name,
				customDomain: whiteLabelSite.customDomain
			})
			.from(whiteLabelSite)
			.where(eq(whiteLabelSite.userId, userId))
	]);

	return {
		...row,
		memberships,
		whiteLabelSites,
		storedSecrets: secrets.total,
		lifetimeSecrets: lifetime?.secrets ?? 0,
		lifetimeSecretRequests: lifetime?.secretRequests ?? 0,
		activeApiKeys: apiKeys.total
	};
};

// --- User changes ---

export type SetUserRoleResult =
	| { ok: true; changed: boolean }
	| { ok: false; reason: 'not_found' | 'self_demotion' | 'not_admin' };

/**
 * Grants or revokes the admin role. An admin can't revoke their own role, so the
 * last admin can never lock everyone out. The change and its audit event are
 * written in one transaction: no unrecorded role change.
 */
export const setUserRole = async ({
	admin,
	targetUserId,
	role,
	context
}: {
	admin: { id: string; email: string };
	targetUserId: string;
	role: Role;
	context?: AuditRequestContext;
}): Promise<SetUserRoleResult> => {
	if (targetUserId === admin.id && role !== Role.ADMIN) {
		return { ok: false, reason: 'self_demotion' };
	}

	return db.transaction(async (tx) => {
		// Lock both rows, in id order so two concurrent changes can't deadlock. Two
		// admins revoking each other at once then run one after the other, and the
		// second finds it is no longer an admin: there is always one left.
		const rows = await tx
			.select({ id: user.id, email: user.email, role: user.role })
			.from(user)
			.where(inArray(user.id, [admin.id, targetUserId]))
			.orderBy(asc(user.id))
			.for('update');

		const actor = rows.find((row) => row.id === admin.id);
		const target = rows.find((row) => row.id === targetUserId);

		if (actor?.role !== Role.ADMIN) return { ok: false, reason: 'not_admin' } as const;
		if (!target) return { ok: false, reason: 'not_found' } as const;

		const previousRole = target.role ?? Role.USER;
		if (previousRole === role) return { ok: true, changed: false } as const;

		await tx.update(user).set({ role }).where(eq(user.id, targetUserId));
		await recordAdminAuditEvent(
			{
				action: AuditAction.ADMIN_USER_ROLE_CHANGED,
				actor: { type: 'user', userId: admin.id, email: admin.email },
				target: { type: 'user', id: target.id, label: target.email },
				context,
				metadata: { from: previousRole, to: role }
			},
			tx
		);

		return { ok: true, changed: true } as const;
	});
};
