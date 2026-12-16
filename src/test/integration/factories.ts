import { randomUUID } from 'node:crypto';

import { scryptHash } from '#lib/crypto.ts';
import { type ApiKeyScope, scopesForKeyOwner } from '#lib/data/api-keys.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { createApiKey } from '#lib/server/api-keys.ts';
import { preferencesSchema } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import {
	invite,
	membership,
	organization,
	secret,
	user,
	whiteLabelSite
} from '#lib/server/db/schema.ts';

type NewUser = typeof user.$inferInsert;
export type User = typeof user.$inferSelect;
type NewSecret = typeof secret.$inferInsert;
type NewOrganization = typeof organization.$inferInsert;
type NewWhiteLabelSite = typeof whiteLabelSite.$inferInsert;

const unique = () => randomUUID().slice(0, 8);

export const createUser = async (overrides: Partial<NewUser> = {}) => {
	const [row] = await db
		.insert(user)
		.values({
			email: `user-${unique()}@example.test`,
			emailVerified: true,
			subscriptionTier: TierOptions.CONFIDENTIAL,
			...overrides
		})
		.returning();
	return row;
};

/**
 * The shape `validateSessionToken` puts on `locals.user` for this user, so tests
 * see exactly what a signed-in request sees (no password hash, `hasPassword`
 * derived, preferences parsed).
 */
export const sessionUser = (row: User): NonNullable<App.Locals['user']> => ({
	id: row.id,
	name: row.name,
	email: row.email,
	googleId: row.googleId,
	stripeCustomerId: row.stripeCustomerId,
	role: row.role,
	subscriptionTier: row.subscriptionTier,
	picture: row.picture,
	preferences: preferencesSchema.parse(row.preferences || undefined),
	encryptionEnabled: row.encryptionEnabled,
	marketingOptIn: row.marketingOptIn,
	marketingPromptedAt: row.marketingPromptedAt,
	hasPassword: row.passwordHash !== null,
	// Tests that need these set them on the returned object.
	mfaEnabled: false,
	mfaSetupRequired: false
});

export const createOrganization = async (
	members: { userId: string; role: MembershipRole }[],
	overrides: Partial<NewOrganization> = {}
) => {
	const [org] = await db
		.insert(organization)
		.values({ name: `Org ${unique()}`, ...overrides })
		.returning();
	if (members.length) {
		await db.insert(membership).values(members.map((m) => ({ ...m, organizationId: org.id })));
	}
	return org;
};

export const createInvite = async (
	organizationId: string,
	invitedByUserId: string,
	overrides: Partial<typeof invite.$inferInsert> = {}
) => {
	const [row] = await db
		.insert(invite)
		.values({
			organizationId,
			invitedByUserId,
			email: `invitee-${unique()}@example.test`,
			token: unique(),
			membershipRole: MembershipRole.MEMBER,
			expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
			...overrides
		})
		.returning();
	return row;
};

export const createWhiteLabelSite = async (overrides: Partial<NewWhiteLabelSite> = {}) => {
	const [row] = await db
		.insert(whiteLabelSite)
		.values({
			customDomain: `wl-${unique()}.example.test`,
			name: 'Tenant',
			published: false,
			...overrides
		})
		.returning();
	return row;
};

/** Inserts a secret row. Pass `password` to store its scrypt hash like the app does. */
export const createSecret = async (overrides: Partial<NewSecret> & { password?: string } = {}) => {
	const { password, ...rest } = overrides;
	const [row] = await db
		.insert(secret)
		.values({
			secretIdHash: `hash-${unique()}`,
			receiptId: unique(),
			publicKey: 'test-public-key',
			meta: 'encrypted-meta',
			content: 'encrypted-content',
			expiresAt: new Date(Date.now() + 60 * 60 * 1000),
			passwordHash: password ? await scryptHash(password) : undefined,
			...rest
		})
		.returning();
	return row;
};

/**
 * An API key as the API keys page creates it (hashed, scoped). Defaults: every scope of
 * its kind, never expires. Returns the row and the one-time `token`.
 */
export const issueApiKey = async (options: {
	userId: string;
	organizationId?: string | null;
	scopes?: ApiKeyScope[];
	expiresInDays?: number;
}) =>
	createApiKey({
		userId: options.userId,
		organizationId: options.organizationId ?? null,
		description: 'Test key',
		scopes: options.scopes ?? scopesForKeyOwner(!!options.organizationId),
		expiresInDays: options.expiresInDays ?? 0
	});
