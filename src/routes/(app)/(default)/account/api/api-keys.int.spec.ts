import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { hashApiKey } from '#lib/server/api-keys.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, organization } from '#lib/server/db/schema.ts';
import { invoke, loaded, orHttpError } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	issueApiKey,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { actions, load } = await import('./+page.server');
const orgApiPage = await import('../org/[orgId]/api/+page.server');

const locals = (account: User, effectiveTier = account.subscriptionTier) => ({
	user: sessionUser(account),
	effectiveTier
});

// Keys need a name; tests about other fields don't care which.
const create = (account: User, data: Record<string, string | string[]>) =>
	invoke(actions.createAPIToken, {
		superform: { description: 'Test key', ...data },
		locals: locals(account)
	});

const keysOf = (userId: string) => db.select().from(apiKey).where(eq(apiKey.userId, userId));

describe('createAPIToken', () => {
	test('returns the key once and stores only its hash, scopes and expiry', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });

		const result = (await create(account, {
			description: 'CI',
			owner: 'personal',
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '30'
		})) as { createdApiKey: { token: string } };

		const token = result.createdApiKey.token;
		expect(token).toMatch(/^ak_/);

		const [row] = await keysOf(account.id);
		expect(row.key).toBeNull();
		expect(row.keyHash).toBe(await hashApiKey(token));
		expect(row.scopes).toEqual([ApiKeyScope.SECRETS_WRITE]);
		expect(row.organizationId).toBeNull();
		const days = (row.expiresAt!.getTime() - Date.now()) / 86_400_000;
		expect(days).toBeGreaterThan(29.9);
		expect(days).toBeLessThanOrEqual(30);
	});

	test('refuses a key without a name', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const result = await create(account, {
			description: '  ',
			owner: 'personal',
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		});
		expect(result).toMatchObject({ status: 400 });
		expect(await keysOf(account.id)).toHaveLength(0);
	});

	test('refuses scopes a personal key cannot hold', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const result = await create(account, {
			owner: 'personal',
			scopes: [ApiKeyScope.AUDIT_READ],
			expiresInDays: '90'
		});
		expect(result).toMatchObject({ status: 400 });
		expect(await keysOf(account.id)).toHaveLength(0);
	});

	test('refuses an owner that is neither "personal" nor an organization id', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const result = await create(account, {
			owner: 'not-a-uuid',
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		});
		expect(result).toMatchObject({ status: 400 });
		expect(await keysOf(account.id)).toHaveLength(0);
	});

	test('refuses personal keys without API access in the plan', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.CONFIDENTIAL });
		const result = await create(account, {
			owner: 'personal',
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		});
		expect(result).toMatchObject({ status: 403 });
	});

	test('lets admins create organization keys, but only owners grant audit:read', async () => {
		const ownerAccount = await createUser();
		const adminAccount = await createUser();
		const org = await createOrganization(
			[
				{ userId: ownerAccount.id, role: MembershipRole.OWNER },
				{ userId: adminAccount.id, role: MembershipRole.ADMIN }
			],
			{ subscriptionTier: TierOptions.TOP_SECRET_SERVICE }
		);

		const byAdmin = await create(adminAccount, {
			owner: org.id,
			scopes: [ApiKeyScope.SECRETS_WRITE, ApiKeyScope.AUDIT_READ],
			expiresInDays: '90'
		});
		expect(byAdmin).toMatchObject({ status: 403 });

		await create(adminAccount, {
			owner: org.id,
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		});
		await create(ownerAccount, {
			owner: org.id,
			scopes: [ApiKeyScope.AUDIT_READ],
			expiresInDays: '0'
		});

		const keys = await db.select().from(apiKey).where(eq(apiKey.organizationId, org.id));
		expect(keys.map((key) => key.scopes).sort()).toEqual([
			[ApiKeyScope.AUDIT_READ],
			[ApiKeyScope.SECRETS_WRITE]
		]);
		expect(keys.find((key) => key.userId === ownerAccount.id)?.expiresAt).toBeNull();
	});

	test("refuses members who aren't owners or admins", async () => {
		const member = await createUser();
		const org = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const result = await create(member, {
			owner: org.id,
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		});
		expect(result).toMatchObject({ status: 403 });
	});

	test("expired keys don't count against the limit", async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		for (let i = 0; i < 5; i++) await issueApiKey({ userId: account.id });
		await db
			.update(apiKey)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(apiKey.userId, account.id));

		const result = (await create(account, {
			owner: 'personal',
			scopes: [ApiKeyScope.SECRETS_WRITE],
			expiresInDays: '90'
		})) as { createdApiKey?: unknown };
		expect(result.createdApiKey).toBeDefined();
	});
});

describe('API keys page', () => {
	test('lists only personal keys, never the key or its hash', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const org = await createOrganization([{ userId: account.id, role: MembershipRole.ADMIN }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		await createOrganization([{ userId: account.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		await issueApiKey({ userId: account.id });
		await issueApiKey({ userId: account.id, organizationId: org.id });
		const legacyToken = `ak_legacy-${crypto.randomUUID()}`;
		await db.insert(apiKey).values({ key: legacyToken, userId: account.id });

		const data = loaded(await invoke(load, { locals: locals(account) }));

		expect(data.owner.id).toBe('personal');
		expect(data.owner.keys).toHaveLength(2);
		expect(
			data.owner.keys.every((key: { organizationId: string | null }) => key.organizationId === null)
		).toBe(true);
		expect(data.apiKeyForm.data.owner).toBe('personal');
		// Points to the organizations whose keys this user manages, not those they're only in.
		expect(data.managedOrganizations).toEqual([{ id: org.id, name: org.name }]);

		const serialized = JSON.stringify(data);
		expect(serialized).not.toContain(legacyToken);
		expect(serialized).not.toContain('keyHash');
	});
});

describe('organization API keys page', () => {
	const orgPage = async (account: User, orgId: string, role: MembershipRole) =>
		invoke(orgApiPage.load, {
			params: { orgId },
			locals: locals(account),
			parent: async () => ({
				org: (await db.select().from(organization).where(eq(organization.id, orgId)))[0],
				isOrgOwner: role === MembershipRole.OWNER,
				isOrgAdmin: role === MembershipRole.ADMIN
			})
		});

	test("lists the organization's keys, whoever created them", async () => {
		const admin = await createUser();
		const owner = await createUser();
		const org = await createOrganization(
			[
				{ userId: owner.id, role: MembershipRole.OWNER },
				{ userId: admin.id, role: MembershipRole.ADMIN }
			],
			{ subscriptionTier: TierOptions.TOP_SECRET_SERVICE }
		);
		await issueApiKey({ userId: owner.id, organizationId: org.id });
		await issueApiKey({ userId: admin.id });

		const data = loaded(await orgPage(admin, org.id, MembershipRole.ADMIN));

		expect(data.owner.id).toBe(org.id);
		expect(data.owner.keys).toHaveLength(1);
		expect(data.owner.hasApiAccess).toBe(true);
		// Admins can't grant the activity log.
		expect(data.owner.grantableScopes).toEqual([ApiKeyScope.SECRETS_WRITE]);
		expect(data.apiKeyForm.data.owner).toBe(org.id);
	});

	test('is for owners and admins only', async () => {
		const member = await createUser();
		const org = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});

		const result = await orHttpError(orgPage(member, org.id, MembershipRole.MEMBER));
		expect(result).toMatchObject({ status: 403 });
	});
});
