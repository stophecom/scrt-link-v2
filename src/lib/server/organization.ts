import { sha256Hash } from '@scrt-link/core';
import { and, eq, gt, or } from 'drizzle-orm';

import { generateBase64Token } from '#lib/crypto.ts';
import { InviteStatus, MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { combineTiers, getOrgMemberLimit } from '#lib/data/plans.ts';
import { DAY } from '#lib/data/units.ts';

import type { OwnedOrganizationState } from './account-deletion';
import { db } from './db';
import {
	apiKey,
	invite,
	membership,
	type Organization,
	organization,
	type User,
	user
} from './db/schema';
import { sendOrganisationInvitationEmail } from './transactional-email';

type GetOrganizationById = {
	organizationId: string;
};
export const getOrganizationById = async ({ organizationId }: GetOrganizationById) => {
	const [result] = await db
		.select()
		.from(organization)
		.where(eq(organization.id, organizationId))
		.limit(1);
	return result;
};

/**
 * Seats an organization uses against its plan's member limit: members plus
 * pending, unexpired invites (an invite holds a seat until it is accepted,
 * revoked or expires).
 */
export const countOrgSeatsInUse = async (organizationId: Organization['id']) => {
	const [members, invites] = await Promise.all([
		db.$count(membership, eq(membership.organizationId, organizationId)),
		db.$count(
			invite,
			and(
				eq(invite.organizationId, organizationId),
				eq(invite.status, InviteStatus.PENDING),
				gt(invite.expiresAt, new Date())
			)
		)
	]);
	return { members, invites, total: members + invites };
};

/** The org's member limit (from its plan) and seats in use. `limit` is null
 *  when the org has no business plan. */
export const getOrgMemberUsage = async (organizationId: Organization['id']) => {
	const [[org], usage] = await Promise.all([
		db
			.select({ tier: organization.subscriptionTier })
			.from(organization)
			.where(eq(organization.id, organizationId))
			.limit(1),
		countOrgSeatsInUse(organizationId)
	]);
	return { ...usage, limit: getOrgMemberLimit(org?.tier) };
};

export const getOrganizationsByUserId = async (userId: User['id']) =>
	await db
		.select({
			id: organization.id,
			name: organization.name,
			stripeCustomerId: organization.stripeCustomerId,
			role: membership.role
		})
		.from(membership)
		.innerJoin(organization, eq(membership.organizationId, organization.id))
		.where(eq(membership.userId, userId));

/**
 * Resolves the email that should be used for an org's Stripe customer / billing.
 * Preference order: the designated billing owner (if still a member) → the
 * provided fallback (typically the acting user) → any org owner.
 * Stripe stores the only persisted copy of the billing email, so this is the
 * single source of truth for seeding and re-syncing it.
 */
export const getOrgBillingEmail = async (
	organizationId: Organization['id'],
	fallbackEmail?: string
): Promise<string | undefined> => {
	const [org] = await db
		.select({ billingOwnerId: organization.billingOwnerId })
		.from(organization)
		.where(eq(organization.id, organizationId))
		.limit(1);

	// Prefer the designated billing owner, but only if they are still a member.
	if (org?.billingOwnerId) {
		const [row] = await db
			.select({ email: user.email })
			.from(membership)
			.innerJoin(user, eq(membership.userId, user.id))
			.where(
				and(
					eq(membership.userId, org.billingOwnerId),
					eq(membership.organizationId, organizationId)
				)
			)
			.limit(1);
		if (row?.email) return row.email;
	}

	if (fallbackEmail) return fallbackEmail;

	// Last resort: any owner of the org.
	const [owner] = await db
		.select({ email: user.email })
		.from(membership)
		.innerJoin(user, eq(membership.userId, user.id))
		.where(
			and(eq(membership.organizationId, organizationId), eq(membership.role, MembershipRole.OWNER))
		)
		.limit(1);

	return owner?.email;
};

export const getMembersByOrganizationId = async (organizationId: Organization['id']) =>
	await db
		.select({
			userId: user.id,
			name: user.name,
			email: user.email,
			picture: user.picture,
			role: membership.role
		})
		.from(membership)
		.innerJoin(user, eq(membership.userId, user.id))
		.where(eq(membership.organizationId, organizationId));

export const isMemberOfOrganization = async (
	userId: string,
	organizationId: string
): Promise<boolean> => {
	const result = await db.query.membership.findFirst({
		where: and(eq(membership.userId, userId), eq(membership.organizationId, organizationId))
	});

	return !!result;
};

export const getActiveApiKeysByOrgId = async (organizationId: Organization['id']) =>
	await db
		.select()
		.from(apiKey)
		.where(and(eq(apiKey.organizationId, organizationId), eq(apiKey.revoked, false)));

export const isUserOrgOwnerOrAdmin = async (
	userId: string,
	organizationId: string
): Promise<boolean> => {
	const result = await db.query.membership.findFirst({
		where: and(
			eq(membership.userId, userId),
			eq(membership.organizationId, organizationId),
			or(eq(membership.role, MembershipRole.OWNER), eq(membership.role, MembershipRole.ADMIN))
		)
	});
	return !!result;
};
export const getInvitesByOrganizationId = async (organizationId: Organization['id']) =>
	await db
		.select({
			inviteId: invite.id,
			name: invite.name,
			email: invite.email,
			expiresAt: invite.expiresAt,
			acceptedAt: invite.acceptedAt,
			status: invite.status,
			role: invite.membershipRole
		})
		.from(invite)
		.where(eq(invite.organizationId, organizationId));

type InviteUserToOrganization = {
	userId: string;
	email: string;
	name?: string;
	membershipRole: MembershipRole;
	organizationId: string;
};
export const inviteUserToOrganization = async ({
	userId,
	email,
	name,
	membershipRole,
	organizationId
}: InviteUserToOrganization) => {
	const otpToken = generateBase64Token();
	const otpTokenHash = await sha256Hash(otpToken);

	const expiresAt = new Date(Date.now() + 7 * DAY);

	await db.insert(invite).values({
		email,
		name,
		organizationId,
		membershipRole,
		invitedByUserId: userId,
		token: otpTokenHash,
		expiresAt
	});

	const organization = await getOrganizationById({ organizationId });
	const organizationName = organization.name;

	await sendOrganisationInvitationEmail(email, otpToken, organizationName);
};

export type MembersAndInvitesByOrganization = {
	userId?: string;
	inviteId?: string;
	name: string | null;
	email: string;
	picture: string | null;
	role: MembershipRole | null;
	status: InviteStatus | null;
};

export const ORG_PLAN_TO_MEMBER_TIER: Partial<Record<TierOptions, TierOptions>> = {
	[TierOptions.SECRET_SERVICE]: TierOptions.SECRET,
	[TierOptions.TOP_SECRET_SERVICE]: TierOptions.TOP_SECRET
};

export type TierMembership = {
	subscriptionTier: TierOptions | null;
	role: MembershipRole | null;
};

/** The tier a user acts with: their personal plan combined with what their organizations confer. */
export const effectiveTierFromMemberships = (
	userTier: TierOptions,
	memberships: TierMembership[]
): TierOptions => {
	let effective = userTier;

	for (const org of memberships) {
		if (!org.subscriptionTier) continue;

		// Owners and admins get the org tier directly (SECRET_SERVICE includes whiteLabel: true).
		// Members get the conferred personal equivalent — enough for secret creation
		// but without org management features like white-label setup.
		const candidate =
			org.role === MembershipRole.OWNER || org.role === MembershipRole.ADMIN
				? org.subscriptionTier
				: ORG_PLAN_TO_MEMBER_TIER[org.subscriptionTier];

		if (candidate) {
			effective = combineTiers(effective, candidate);
		}
	}

	return effective;
};

export const getEffectiveTierForUser = async (
	userId: string,
	userTier: TierOptions
): Promise<TierOptions> => {
	const orgs = await db
		.select({ subscriptionTier: organization.subscriptionTier, role: membership.role })
		.from(membership)
		.innerJoin(organization, eq(membership.organizationId, organization.id))
		.where(eq(membership.userId, userId));

	return effectiveTierFromMemberships(userTier, orgs);
};

export const getMembersAndInvitesByOrganization = async (organizationId: Organization['id']) => {
	const existingMembers = await getMembersByOrganizationId(organizationId);

	const invitedMembers = await getInvitesByOrganizationId(organizationId);

	const mergedMap = new Map<string, MembersAndInvitesByOrganization>();

	// Add existing members first
	for (const member of existingMembers) {
		mergedMap.set(member.email, {
			userId: member.userId,
			name: member.name ?? null,
			email: member.email,
			picture: member.picture ?? null,
			role: member.role ?? null,
			status: InviteStatus.ACCEPTED
		});
	}

	// Add invited members if email not already present
	for (const invite of invitedMembers) {
		if (!mergedMap.has(invite.email)) {
			let status: InviteStatus = invite.status ?? InviteStatus.PENDING;
			if (invite.expiresAt < new Date()) {
				status = InviteStatus.EXPIRED;
			}

			mergedMap.set(invite.email, {
				inviteId: invite.inviteId,
				name: invite.name ?? null,
				email: invite.email,
				picture: null,
				role: invite.role ?? null,
				status: status
			});
		}
	}

	return Array.from(mergedMap.values());
};

/**
 * Organizations where the given user holds the OWNER role, with head counts for
 * owners and members. Feeds planOwnedOrganizationsForAccountDeletion.
 */
export const getOwnedOrganizationStates = async (
	userId: User['id']
): Promise<OwnedOrganizationState[]> => {
	const ownedOrganizations = await db
		.select({
			id: organization.id,
			name: organization.name,
			stripeCustomerId: organization.stripeCustomerId
		})
		.from(membership)
		.innerJoin(organization, eq(membership.organizationId, organization.id))
		.where(and(eq(membership.userId, userId), eq(membership.role, MembershipRole.OWNER)));

	return await Promise.all(
		ownedOrganizations.map(async (org) => {
			const memberships = await db
				.select({ role: membership.role })
				.from(membership)
				.where(eq(membership.organizationId, org.id));

			return {
				...org,
				ownerCount: memberships.filter((item) => item.role === MembershipRole.OWNER).length,
				memberCount: memberships.length
			};
		})
	);
};
