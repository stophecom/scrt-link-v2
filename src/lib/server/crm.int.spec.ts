import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import * as auth from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, stats, user } from '#lib/server/db/schema.ts';
import type { CrmContact } from '#lib/server/email/types.ts';
import { makeEvent } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite
} from '#test/integration/factories.ts';

const crm = vi.hoisted(() => ({
	configured: true,
	listIds: [2, 7],
	upsert: vi.fn<(contact: CrmContact) => Promise<void>>(async () => {}),
	delete: vi.fn(async () => {}),
	import: vi.fn<(contacts: CrmContact[]) => Promise<void>>(async () => {}),
	defineAttributes: vi.fn(async () => {}),
	unsubscribed: vi.fn<() => Promise<string[]>>(async () => []),
	unsubscribedAt: vi.fn<(email: string) => Promise<Date | null>>(async () => null)
}));
vi.mock('#lib/server/email/index.ts', () => ({ getAudiences: () => crm }));

const {
	buildContactAttributes,
	isWorkEmail,
	loadContactSources,
	syncAllContacts,
	syncContact,
	syncContactOnMilestone
} = await import('./crm');

beforeEach(() => {
	crm.configured = true;
	for (const fn of [crm.upsert, crm.delete, crm.import, crm.defineAttributes]) fn.mockClear();
	crm.upsert.mockImplementation(async () => {});
	crm.unsubscribed.mockReset().mockResolvedValue([]);
	crm.unsubscribedAt.mockReset().mockResolvedValue(null);
});

const attributesOf = async (userId: string) => {
	const [source] = await loadContactSources([userId]);
	return buildContactAttributes(source);
};

describe('crm: contact attributes', () => {
	test('a new free user', async () => {
		const account = await createUser({ email: 'jane@gmail.com', name: 'Jane' });

		expect(await attributesOf(account.id)).toMatchObject({
			FIRSTNAME: 'Jane',
			SIGNUP_DATE: account.createdAt.toISOString().slice(0, 10),
			LAST_LOGIN: null,
			PLAN: TierOptions.CONFIDENTIAL,
			WORK_EMAIL: false,
			MARKETING_OPT_IN: false,
			ORG_ROLE: 'none',
			ORG_NAME: '',
			ORG_PLAN: '',
			ORG_SEATS: 0,
			WHITE_LABEL: 'none',
			SECRETS_CREATED: 0,
			REQUESTS_CREATED: 0,
			API_KEYS: 0
		});
	});

	test('the organization with the highest role and plan describes the user', async () => {
		const account = await createUser({ email: 'cto@acme.example' });
		const teammate = await createUser();
		const paid = await createOrganization(
			[
				{ userId: account.id, role: MembershipRole.OWNER },
				{ userId: teammate.id, role: MembershipRole.MEMBER }
			],
			{ name: 'Acme', subscriptionTier: TierOptions.SECRET_SERVICE }
		);
		// Member of another org: owner outranks member.
		const other = await createUser();
		await createOrganization([
			{ userId: other.id, role: MembershipRole.OWNER },
			{ userId: account.id, role: MembershipRole.MEMBER }
		]);
		await createWhiteLabelSite({ organizationId: paid.id, published: true });
		await db.insert(stats).values({
			scope: 'user',
			userId: account.id,
			totalSecrets: 12,
			totalSecretRequests: 3
		});
		await db.insert(apiKey).values([
			{ userId: account.id, key: 'ak_live_1' },
			{ userId: account.id, key: 'ak_revoked', revoked: true }
		]);

		expect(await attributesOf(account.id)).toMatchObject({
			WORK_EMAIL: true,
			ORG_ROLE: 'owner',
			ORG_NAME: 'Acme',
			ORG_PLAN: TierOptions.SECRET_SERVICE,
			ORG_SEATS: 2,
			WHITE_LABEL: 'published',
			SECRETS_CREATED: 12,
			REQUESTS_CREATED: 3,
			API_KEYS: 1
		});
		expect(await attributesOf(teammate.id)).toMatchObject({
			ORG_ROLE: 'member',
			ORG_PLAN: TierOptions.SECRET_SERVICE,
			WHITE_LABEL: 'published'
		});
	});

	test('an unpaid organization has no ORG_PLAN; a personal site counts as draft', async () => {
		const account = await createUser();
		await createOrganization([{ userId: account.id, role: MembershipRole.ADMIN }], {
			subscriptionTier: TierOptions.CONFIDENTIAL
		});
		await createWhiteLabelSite({ userId: account.id, published: false });

		expect(await attributesOf(account.id)).toMatchObject({
			ORG_ROLE: 'admin',
			ORG_PLAN: '',
			WHITE_LABEL: 'draft'
		});
	});

	test('freemail domains are not work emails', () => {
		expect(isWorkEmail('a@gmail.com')).toBe(false);
		expect(isWorkEmail('a@outlook.de')).toBe(false);
		expect(isWorkEmail('a@proton.me')).toBe(false);
		expect(isWorkEmail('a@Bluewin.ch')).toBe(false);
		expect(isWorkEmail('a@acme.com')).toBe(true);
		expect(isWorkEmail('a@mail.acme.com')).toBe(true);
	});
});

describe('crm: sync', () => {
	test('pushes the contact with its consent and our user id', async () => {
		const account = await createUser({ marketingOptIn: true });

		await syncContact(account.id);

		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({
				email: account.email,
				externalId: account.id,
				newsletter: true,
				attributes: expect.objectContaining({ MARKETING_OPT_IN: true })
			})
		);
	});

	test('a CRM outage never fails the caller', async () => {
		const account = await createUser();
		crm.upsert.mockRejectedValueOnce(new Error('Brevo is down'));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(syncContact(account.id)).resolves.toBeUndefined();
		expect(log).toHaveBeenCalled();
		log.mockRestore();
	});

	test('syncs on usage milestones only', async () => {
		const account = await createUser();
		await db.insert(stats).values({ scope: 'user', userId: account.id, totalSecrets: 2 });
		await syncContactOnMilestone(account.id);
		expect(crm.upsert).not.toHaveBeenCalled();

		await db.update(stats).set({ totalSecrets: 3 }).where(eq(stats.userId, account.id));
		await syncContactOnMilestone(account.id);
		expect(crm.upsert).toHaveBeenCalledTimes(1);
	});

	test('sign-in syncs once per day', async () => {
		const account = await createUser();

		await auth.createSession(makeEvent().event, account.id);
		await auth.createSession(makeEvent().event, account.id);
		expect(crm.upsert).toHaveBeenCalledTimes(1);
		expect(crm.upsert.mock.calls[0][0].attributes.LAST_LOGIN).toBe(
			new Date().toISOString().slice(0, 10)
		);

		// A sign-in on a later day syncs again.
		await db
			.update(user)
			.set({ lastLoginAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
			.where(eq(user.id, account.id));
		await auth.createSession(makeEvent().event, account.id);
		expect(crm.upsert).toHaveBeenCalledTimes(2);
	});

	test('the nightly sync defines the attributes and imports every user', async () => {
		const first = await createUser();
		const second = await createUser();

		expect(await syncAllContacts()).toBe(2);
		expect(crm.defineAttributes).toHaveBeenCalledWith(
			expect.arrayContaining([{ name: 'ORG_PLAN', type: 'text' }])
		);
		const imported = crm.import.mock.calls.flatMap(([contacts]) => contacts.map((c) => c.email));
		expect(imported.sort()).toEqual([first.email, second.email].sort());
	});

	test('the nightly sync does nothing where the CRM is not set up', async () => {
		await createUser();
		crm.configured = false;

		expect(await syncAllContacts()).toBe(0);
		expect(crm.defineAttributes).not.toHaveBeenCalled();
		expect(crm.import).not.toHaveBeenCalled();
	});

	test('the nightly sync opts out users who unsubscribed in the CRM before importing', async () => {
		const DAY = 24 * 60 * 60 * 1000;
		const unsubscribed = await createUser({
			email: 'Jane@Acme.example',
			marketingOptIn: true,
			marketingOptInChangedAt: new Date(Date.now() - 10 * DAY)
		});
		// Unsubscribed earlier, then opted in again in Settings.
		const optedInAgain = await createUser({
			marketingOptIn: true,
			marketingOptInChangedAt: new Date(Date.now() - DAY)
		});
		const subscribed = await createUser({ marketingOptIn: true });
		const unsubscribedAt = new Date(Date.now() - 2 * DAY);
		crm.unsubscribed.mockResolvedValue(['jane@acme.example', optedInAgain.email]);
		crm.unsubscribedAt.mockResolvedValue(unsubscribedAt);

		await syncAllContacts();

		const consent = async (id: string) => (await db.select().from(user).where(eq(user.id, id)))[0];
		expect(await consent(unsubscribed.id)).toMatchObject({
			marketingOptIn: false,
			marketingOptInChangedAt: unsubscribedAt
		});
		expect((await consent(optedInAgain.id)).marketingOptIn).toBe(true);
		expect((await consent(subscribed.id)).marketingOptIn).toBe(true);
		// The live sync that lifted their unsubscribe may have failed: lifted again.
		expect(crm.upsert).toHaveBeenCalledTimes(1);
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ externalId: optedInAgain.id, resubscribe: true })
		);
		const newsletter = Object.fromEntries(
			crm.import.mock.calls.flatMap(([contacts]) => contacts.map((c) => [c.email, c.newsletter]))
		);
		expect(newsletter).toEqual({
			[unsubscribed.email]: false,
			[optedInAgain.email]: true,
			[subscribed.email]: true
		});
	});

	test('an unsubscribe of unknown time never overrides a recorded opt-in', async () => {
		// E.g. blocked after a hard bounce: Brevo has no unsubscribe on record.
		const optedIn = await createUser({ marketingOptIn: true, marketingOptInChangedAt: new Date() });
		// Opted in before consent changes were recorded.
		const legacy = await createUser({ marketingOptIn: true, marketingOptInChangedAt: null });
		crm.unsubscribed.mockResolvedValue([optedIn.email, legacy.email]);
		crm.unsubscribedAt.mockResolvedValue(null);

		await syncAllContacts();

		const optIn = async (id: string) =>
			(await db.select().from(user).where(eq(user.id, id)))[0].marketingOptIn;
		expect(await optIn(optedIn.id)).toBe(true);
		expect(await optIn(legacy.id)).toBe(false);
		// Not lifted either: there is no unsubscribe the opt-in is known to be newer than.
		expect(crm.upsert).not.toHaveBeenCalled();
	});

	test('the nightly sync imports nothing when the unsubscribes cannot be read', async () => {
		await createUser({ marketingOptIn: true });
		crm.unsubscribed.mockRejectedValue(new Error('Brevo is down'));

		await expect(syncAllContacts()).rejects.toThrow('Brevo is down');
		expect(crm.import).not.toHaveBeenCalled();
	});

	test('only an explicit opt-in lifts an unsubscribe', async () => {
		const account = await createUser({ marketingOptIn: true });

		await syncContact(account.id);
		expect(crm.upsert.mock.calls[0][0]).not.toHaveProperty('resubscribe');

		await syncContact(account.id, { resubscribe: true });
		expect(crm.upsert.mock.calls[1][0]).toMatchObject({ newsletter: true, resubscribe: true });
	});
});
