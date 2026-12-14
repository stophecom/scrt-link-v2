import { eq, inArray, or } from 'drizzle-orm';

import { TierOptions } from '#lib/data/enums.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { LocalizedWhiteLabelMessage } from '#lib/types.ts';

import { db } from './db';
import { membership, organization, user, whiteLabelSite } from './db/schema';
import { getMembersByOrganizationId } from './organization';

// Resolves the editable title/lead for a white-label page section (the secret
// request `/r` flow or the secret reception `/s` reveal flow) from the site's
// stored messages, in the active locale. Returns empty strings when unset so
// callers can fall back to the default i18n copy.
export const getWhiteLabelPageTexts = (
	site: { messages?: unknown } | null | undefined,
	section: 'request' | 'reception'
): { title: string; lead: string } => {
	const locale = getLocale();
	const messages = site?.messages as LocalizedWhiteLabelMessage | undefined;
	const sectionMessages = messages?.[locale]?.[section];

	return {
		title: sectionMessages?.title || '',
		lead: sectionMessages?.lead || ''
	};
};

export const getWhiteLabelSiteByHost = async (host: string) => {
	const [whiteLabelResult] = await db
		.select()
		.from(whiteLabelSite)
		.where(eq(whiteLabelSite.customDomain, host));

	return whiteLabelResult;
};

export const getWhiteLabelSiteByUserId = async (userId: string) => {
	const [whiteLabelResult] = await db
		.select()
		.from(whiteLabelSite)
		.where(eq(whiteLabelSite.userId, userId));

	return whiteLabelResult;
};

export const getWhiteLabelSiteByOrgId = async (organizationId: string) => {
	const [result] = await db
		.select()
		.from(whiteLabelSite)
		.where(eq(whiteLabelSite.organizationId, organizationId));
	return result ?? null;
};

/** Every white-label site a user can reach: their own and those of their organizations, in one query. */
export const getWhiteLabelSitesForUser = async (userId: string) =>
	await db
		.select()
		.from(whiteLabelSite)
		.where(
			or(
				eq(whiteLabelSite.userId, userId),
				inArray(
					whiteLabelSite.organizationId,
					db
						.select({ organizationId: membership.organizationId })
						.from(membership)
						.where(eq(membership.userId, userId))
				)
			)
		);

export const getWhiteLabelSiteById = async (id: string) => {
	const [whiteLabelResult] = await db
		.select()
		.from(whiteLabelSite)
		.where(eq(whiteLabelSite.id, id));

	return whiteLabelResult;
};

export const getWhiteLabelSiteOwnerTier = async (site: {
	userId: string | null;
	organizationId: string | null;
}): Promise<TierOptions> => {
	if (site.userId) {
		const [owner] = await db
			.select({ subscriptionTier: user.subscriptionTier })
			.from(user)
			.where(eq(user.id, site.userId));
		return owner?.subscriptionTier ?? TierOptions.CONFIDENTIAL;
	}

	if (site.organizationId) {
		const [org] = await db
			.select({ subscriptionTier: organization.subscriptionTier })
			.from(organization)
			.where(eq(organization.id, site.organizationId));
		return org?.subscriptionTier ?? TierOptions.CONFIDENTIAL;
	}

	return TierOptions.CONFIDENTIAL;
};

// A white-label site is restricted to its personal owner, or to the members of
// the assigned organization. There is no self-registration on white-label hosts:
// people join by invitation only (see /invite/[token]).
export type WhiteLabelAccessSite = {
	userId: string | null;
	organizationId: string | null;
};

export const isUserAllowedOnWhiteLabelSite = async (
	site: WhiteLabelAccessSite | null | undefined,
	userId: string
): Promise<boolean> => {
	// Fail closed: an unknown site grants nobody access.
	if (!site) {
		return false;
	}

	if (site.userId !== null && site.userId === userId) {
		return true;
	}

	if (!site.organizationId) {
		return false;
	}

	const members = await getMembersByOrganizationId(site.organizationId);

	return members.some((item) => item.userId === userId);
};
