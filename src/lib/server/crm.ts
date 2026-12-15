/**
 * Marketing contacts: keeps each user's contact in the email provider's CRM (Brevo)
 * up to date, with the attributes segments and automations are built on.
 *
 * Every sync is best effort: a CRM outage must never fail a signup, a payment or a
 * login, so errors are logged and swallowed. A later sync (or the backfill) repairs it.
 */
import { and, count, eq, inArray, or, sql } from 'drizzle-orm';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { isUsableApiKey } from '#lib/server/api-keys.ts';
import { db } from '#lib/server/db/index.ts';
import {
	apiKey,
	membership,
	organization,
	stats,
	user,
	whiteLabelSite
} from '#lib/server/db/schema.ts';
import { getAudiences } from '#lib/server/email/index.ts';
import type {
	ContactAttributeType,
	ContactAttributeValue,
	CrmContact
} from '#lib/server/email/types.ts';

export const CONTACT_ATTRIBUTES = {
	FIRSTNAME: 'text',
	SIGNUP_DATE: 'date',
	LAST_LOGIN: 'date',
	PLAN: 'text',
	WORK_EMAIL: 'boolean',
	MARKETING_OPT_IN: 'boolean',
	ORG_ROLE: 'text',
	ORG_NAME: 'text',
	ORG_PLAN: 'text',
	ORG_SEATS: 'float',
	WHITE_LABEL: 'text',
	SECRETS_CREATED: 'float',
	REQUESTS_CREATED: 'float',
	API_KEYS: 'float'
} as const satisfies Record<string, ContactAttributeType>;

type AttributeName = keyof typeof CONTACT_ATTRIBUTES;

export type WhiteLabelState = 'none' | 'draft' | 'published';

export type ContactSource = {
	user: {
		id: string;
		email: string;
		name: string | null;
		subscriptionTier: TierOptions | null;
		marketingOptIn: boolean;
		createdAt: Date;
		lastLoginAt: Date | null;
	};
	memberships: {
		organizationId: string;
		organizationName: string;
		organizationTier: TierOptions | null;
		role: MembershipRole;
		seats: number;
	}[];
	/** The user's own white-label site, if any. */
	ownWhiteLabel: WhiteLabelState;
	/** White-label state per organization the user belongs to. */
	organizationWhiteLabel: Record<string, WhiteLabelState>;
	secretsCreated: number;
	requestsCreated: number;
	apiKeys: number;
};

// Consumer mailbox providers: an address elsewhere is likely a work address.
const FREEMAIL = [
	/^g(oogle)?mail\.com$/,
	/^yahoo\./,
	/^ymail\.com$/,
	/^(hotmail|outlook|live)\./,
	/^msn\.com$/,
	/^(icloud|me|mac)\.com$/,
	/^aol\./,
	/^gmx\./,
	/^web\.de$/,
	/^(proton\.me|protonmail\.(com|ch)|pm\.me)$/,
	/^yandex\./,
	/^(mail\.ru|mail\.com)$/,
	/^(qq|163|126)\.com$/,
	/^zoho(mail)?\.com$/,
	/^(tutanota\.(com|de)|tuta\.(io|com))$/,
	/^(bluewin\.ch|t-online\.de|orange\.fr|free\.fr|libero\.it)$/
];

export const isWorkEmail = (email: string) => {
	const domain = email.split('@').pop()?.trim().toLowerCase() ?? '';
	return domain.length > 0 && !FREEMAIL.some((pattern) => pattern.test(domain));
};

const ROLE_RANK: Record<MembershipRole, number> = {
	[MembershipRole.OWNER]: 3,
	[MembershipRole.ADMIN]: 2,
	[MembershipRole.MEMBER]: 1
};

const TIER_RANK = Object.values(TierOptions);

const tierRank = (tier: TierOptions | null) => (tier ? TIER_RANK.indexOf(tier) : -1);

/** An organization's plan counts only when paid: Confidential is the free default. */
const paidTier = (tier: TierOptions | null) =>
	tier && tier !== TierOptions.CONFIDENTIAL ? tier : null;

/**
 * The organization ORG_* attributes describe when a user belongs to several:
 * highest role, then highest plan, then a stable tiebreak.
 */
export const primaryMembership = (memberships: ContactSource['memberships']) =>
	[...memberships].sort(
		(a, b) =>
			ROLE_RANK[b.role] - ROLE_RANK[a.role] ||
			tierRank(b.organizationTier) - tierRank(a.organizationTier) ||
			a.organizationId.localeCompare(b.organizationId)
	)[0];

const toDate = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

export const buildContactAttributes = (
	source: ContactSource
): Record<AttributeName, ContactAttributeValue> => {
	const primary = primaryMembership(source.memberships);
	const orgWhiteLabel = primary ? source.organizationWhiteLabel[primary.organizationId] : undefined;
	const whiteLabel =
		source.ownWhiteLabel !== 'none' ? source.ownWhiteLabel : (orgWhiteLabel ?? 'none');

	return {
		FIRSTNAME: source.user.name?.trim() || null,
		SIGNUP_DATE: toDate(source.user.createdAt),
		LAST_LOGIN: toDate(source.user.lastLoginAt),
		PLAN: source.user.subscriptionTier ?? TierOptions.CONFIDENTIAL,
		WORK_EMAIL: isWorkEmail(source.user.email),
		MARKETING_OPT_IN: source.user.marketingOptIn,
		// Empty strings (not null) so leaving an organization clears the old values.
		ORG_ROLE: primary ? primary.role.toLowerCase() : 'none',
		ORG_NAME: primary?.organizationName ?? '',
		ORG_PLAN: paidTier(primary?.organizationTier ?? null) ?? '',
		ORG_SEATS: primary?.seats ?? 0,
		WHITE_LABEL: whiteLabel,
		SECRETS_CREATED: source.secretsCreated,
		REQUESTS_CREATED: source.requestsCreated,
		API_KEYS: source.apiKeys
	};
};

export const toCrmContact = (source: ContactSource, { resubscribe = false } = {}): CrmContact => ({
	email: source.user.email,
	externalId: source.user.id,
	attributes: buildContactAttributes(source),
	newsletter: source.user.marketingOptIn,
	// Only lift an unsubscribe for a user who is opted in now.
	...(resubscribe && source.user.marketingOptIn ? { resubscribe: true } : {})
});

const whiteLabelState = (published: boolean | null): WhiteLabelState =>
	published ? 'published' : 'draft';

/** Loads everything the contact attributes need, for many users in a handful of queries. */
export const loadContactSources = async (userIds: string[]): Promise<ContactSource[]> => {
	if (userIds.length === 0) return [];

	const users = await db
		.select({
			id: user.id,
			email: user.email,
			name: user.name,
			subscriptionTier: user.subscriptionTier,
			marketingOptIn: user.marketingOptIn,
			createdAt: user.createdAt,
			lastLoginAt: user.lastLoginAt
		})
		.from(user)
		.where(inArray(user.id, userIds));
	if (users.length === 0) return [];
	const ids = users.map((row) => row.id);

	const memberships = await db
		.select({
			userId: membership.userId,
			role: membership.role,
			organizationId: organization.id,
			organizationName: organization.name,
			organizationTier: organization.subscriptionTier
		})
		.from(membership)
		.innerJoin(organization, eq(membership.organizationId, organization.id))
		.where(inArray(membership.userId, ids));
	const organizationIds = [...new Set(memberships.map((row) => row.organizationId))];

	const [seats, sites, userStats, keys] = await Promise.all([
		organizationIds.length
			? db
					.select({ organizationId: membership.organizationId, seats: count() })
					.from(membership)
					.where(inArray(membership.organizationId, organizationIds))
					.groupBy(membership.organizationId)
			: [],
		db
			.select({
				userId: whiteLabelSite.userId,
				organizationId: whiteLabelSite.organizationId,
				published: whiteLabelSite.published
			})
			.from(whiteLabelSite)
			.where(
				organizationIds.length
					? or(
							inArray(whiteLabelSite.userId, ids),
							inArray(whiteLabelSite.organizationId, organizationIds)
						)
					: inArray(whiteLabelSite.userId, ids)
			),
		db
			.select({
				userId: stats.userId,
				secrets: stats.totalSecrets,
				requests: stats.totalSecretRequests
			})
			.from(stats)
			.where(and(eq(stats.scope, 'user'), inArray(stats.userId, ids))),
		db
			.select({ userId: apiKey.userId, keys: count() })
			.from(apiKey)
			.where(and(inArray(apiKey.userId, ids), isUsableApiKey()))
			.groupBy(apiKey.userId)
	]);

	const seatsByOrg = new Map(seats.map((row) => [row.organizationId, row.seats]));
	const organizationWhiteLabel: Record<string, WhiteLabelState> = {};
	const ownWhiteLabel = new Map<string, WhiteLabelState>();
	for (const site of sites) {
		if (site.organizationId)
			organizationWhiteLabel[site.organizationId] = whiteLabelState(site.published);
		if (site.userId) ownWhiteLabel.set(site.userId, whiteLabelState(site.published));
	}
	const statsByUser = new Map(userStats.map((row) => [row.userId, row]));
	const keysByUser = new Map(keys.map((row) => [row.userId, row.keys]));

	return users.map((row) => {
		const own = memberships.filter((m) => m.userId === row.id);
		return {
			user: { ...row, subscriptionTier: row.subscriptionTier as TierOptions | null },
			memberships: own.map((m) => ({
				organizationId: m.organizationId,
				organizationName: m.organizationName,
				organizationTier: m.organizationTier as TierOptions | null,
				role: (m.role ?? MembershipRole.MEMBER) as MembershipRole,
				seats: seatsByOrg.get(m.organizationId) ?? 0
			})),
			ownWhiteLabel: ownWhiteLabel.get(row.id) ?? 'none',
			organizationWhiteLabel: Object.fromEntries(
				own.map((m) => [m.organizationId, organizationWhiteLabel[m.organizationId] ?? 'none'])
			),
			secretsCreated: statsByUser.get(row.id)?.secrets ?? 0,
			requestsCreated: statsByUser.get(row.id)?.requests ?? 0,
			apiKeys: keysByUser.get(row.id) ?? 0
		};
	});
};

const SYNC_CONCURRENCY = 5;

const logFailure = (what: string, error: unknown) =>
	console.error(`[crm] ${what} failed`, error instanceof Error ? error.message : error);

type SyncOptions = {
	/** The users just opted in to marketing email: lift an earlier unsubscribe in the CRM. */
	resubscribe?: boolean;
};

/** Pushes the users' current state to the CRM. Never throws. */
export const syncContacts = async (userIds: string[], options: SyncOptions = {}) => {
	const audiences = getAudiences();
	// Not set up here (e.g. no list id): skip the queries, and don't log a sync that didn't happen.
	if (!audiences?.configured || userIds.length === 0) return;
	try {
		const sources = await loadContactSources(userIds);
		// A few at a time: an org-wide sync must not burst into Brevo's rate limit.
		for (let i = 0; i < sources.length; i += SYNC_CONCURRENCY) {
			await Promise.all(
				sources
					.slice(i, i + SYNC_CONCURRENCY)
					.map((source) => audiences.upsert(toCrmContact(source, options)))
			);
		}
		if (sources.length) console.log(`[crm] synced ${sources.length} contact(s)`);
	} catch (error) {
		logFailure('contact sync', error);
	}
};

export const syncContact = (userId: string, options: SyncOptions = {}) =>
	syncContacts([userId], options);

/** Syncs every member of an organization (plan, name, seats or white-label changed). */
export const syncOrganizationMembers = async (organizationId: string) => {
	try {
		const members = await db
			.select({ userId: membership.userId })
			.from(membership)
			.where(eq(membership.organizationId, organizationId));
		await syncContacts(members.map((row) => row.userId));
	} catch (error) {
		logFailure('organization sync', error);
	}
};

/** Syncs whoever a white-label site's state shows up for: the org's members, or its owner. */
export const syncWhiteLabelContacts = (site: {
	organizationId?: string | null;
	userId?: string | null;
}) => {
	if (site.organizationId) return syncOrganizationMembers(site.organizationId);
	if (site.userId) return syncContact(site.userId);
};

/** Deletes a contact (account deleted, or the old address after an email change). Never throws. */
export const deleteContact = async (email: string) => {
	try {
		await getAudiences()?.delete(email);
	} catch (error) {
		logFailure('contact delete', error);
	}
};

// Usage counts that are worth a sync (activation, habit, power user); every
// other secret would be an API call for nothing.
const MILESTONES = new Set([1, 3, 10, 25, 100, 250, 1000]);

/** Syncs after a secret or secret request when the user's new total is a milestone. */
export const syncContactOnMilestone = async (userId: string | null | undefined) => {
	if (!userId) return;
	try {
		const [row] = await db
			.select({ secrets: stats.totalSecrets, requests: stats.totalSecretRequests })
			.from(stats)
			.where(and(eq(stats.scope, 'user'), eq(stats.userId, userId)));
		if (row && (MILESTONES.has(row.secrets ?? 0) || MILESTONES.has(row.requests ?? 0))) {
			await syncContact(userId);
		}
	} catch (error) {
		logFailure('milestone sync', error);
	}
};

/** Creates the CRM attributes the contacts use. Safe to run repeatedly. */
export const defineContactAttributes = async () => {
	await getAudiences()?.defineAttributes(
		Object.entries(CONTACT_ATTRIBUTES).map(([name, type]) => ({ name, type }))
	);
};

// --- Unsubscribes from the CRM ---

const SYNC_ALL_BATCH = 1000;

// Emails from Google sign-in are not lower-cased on the way in, and `user.email` is
// unique only case-sensitively: match every account with the address.
const emailMatches = (email: string) => sql`lower(${user.email}) = ${email.toLowerCase()}`;

const withdrawConsent = async (userIds: string[], at: Date) => {
	if (userIds.length === 0) return;
	await db
		.update(user)
		.set({ marketingOptIn: false, marketingOptInChangedAt: at })
		.where(inArray(user.id, userIds));
	console.log(`[crm] ${userIds.length} user(s) unsubscribed from marketing email`);
};

/**
 * Withdraws the marketing consent of the users with this email, who unsubscribed in the
 * CRM at `unsubscribedAt`. A user who opted in again after that keeps their consent.
 * Returns the ids of the users whose consent was withdrawn. Does not sync the contacts.
 */
export const optOutUnsubscribed = async (email: string, unsubscribedAt: Date) => {
	const rows = await db
		.select({ id: user.id, changedAt: user.marketingOptInChangedAt })
		.from(user)
		.where(and(emailMatches(email), eq(user.marketingOptIn, true)));
	const ids = rows
		.filter((row) => !row.changedAt || row.changedAt <= unsubscribedAt)
		.map((row) => row.id);
	await withdrawConsent(ids, unsubscribedAt);
	return ids;
};

/**
 * Brings consent here in line with unsubscribes in the CRM, for users still opted in
 * here whose contact is unsubscribed there:
 * - unsubscribed after their last opt-in (the webhook missed it): consent is withdrawn;
 * - opted in after unsubscribing (the live sync that lifts the unsubscribe failed):
 *   the unsubscribe is lifted again;
 * - no unsubscribe on record (e.g. blocked after a hard bounce): consent is withdrawn
 *   only if the user never gave or changed it here, since an unknown time can't be
 *   compared with an opt-in.
 * Throws on CRM errors. Returns how many users were opted out.
 */
export const reconcileUnsubscribes = async () => {
	const audiences = getAudiences();
	if (!audiences?.configured) return 0;

	const emails = await audiences.unsubscribed();
	const optOuts = new Map<number, string[]>();
	const resubscribes: string[] = [];
	for (let i = 0; i < emails.length; i += SYNC_ALL_BATCH) {
		const candidates = await db
			.select({ id: user.id, email: user.email, changedAt: user.marketingOptInChangedAt })
			.from(user)
			.where(
				and(
					eq(user.marketingOptIn, true),
					inArray(sql<string>`lower(${user.email})`, emails.slice(i, i + SYNC_ALL_BATCH))
				)
			);
		// Few: most unsubscribed contacts were opted out here already.
		for (const candidate of candidates) {
			const unsubscribedAt = await audiences.unsubscribedAt(candidate.email);
			if (unsubscribedAt && candidate.changedAt && candidate.changedAt > unsubscribedAt) {
				resubscribes.push(candidate.id);
			} else if (unsubscribedAt || !candidate.changedAt) {
				const at = (unsubscribedAt ?? new Date()).getTime();
				optOuts.set(at, [...(optOuts.get(at) ?? []), candidate.id]);
			}
		}
	}

	for (const [at, ids] of optOuts) await withdrawConsent(ids, new Date(at));
	await syncContacts(resubscribes, { resubscribe: true });
	return [...optOuts.values()].flat().length;
};

/** Whether an unsubscribe from these CRM lists concerns us (empty: from every list). */
export const isOwnListUnsubscribe = (listIds: number[]) => {
	const own = getAudiences()?.listIds ?? [];
	return listIds.length === 0 || listIds.some((id) => own.includes(id));
};

// --- Nightly sync ---

/**
 * Imports every user into the CRM: defines the attributes, then imports in batches.
 * Runs nightly (cron): the first run fills the CRM, later runs repair whatever the
 * live syncs missed (failed calls, API usage, seats after an account deletion).
 * Unsubscribes made in the CRM are applied here first, so the import can't put an
 * unsubscribed contact back on the newsletter list.
 * Throws on the first failure. Returns the number of contacts sent.
 */
export const syncAllContacts = async () => {
	const audiences = getAudiences();
	if (!audiences?.configured) return 0;
	const optedOut = await reconcileUnsubscribes();
	if (optedOut) console.log(`[crm] opted out ${optedOut} user(s) who unsubscribed in the CRM`);
	await defineContactAttributes();

	const ids = (await db.select({ id: user.id }).from(user).orderBy(user.id)).map((row) => row.id);
	let imported = 0;
	for (let i = 0; i < ids.length; i += SYNC_ALL_BATCH) {
		const sources = await loadContactSources(ids.slice(i, i + SYNC_ALL_BATCH));
		await audiences.import(sources.map((source) => toCrmContact(source)));
		imported += sources.length;
	}
	return imported;
};
