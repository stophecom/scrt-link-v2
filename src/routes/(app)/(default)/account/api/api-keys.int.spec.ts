import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { hashApiKey } from '#lib/server/api-keys.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey } from '#lib/server/db/schema.ts';
import { invoke, loaded } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	issueApiKey,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

import type { ApiKeyOwner } from './+page.server';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { actions, load } = await import('./+page.server');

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
	test('lists personal and managed organization keys, never the key or its hash', async () => {
		const account = await createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });
		const org = await createOrganization([{ userId: account.id, role: MembershipRole.ADMIN }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const memberOnly = await createOrganization(
			[{ userId: account.id, role: MembershipRole.MEMBER }],
			{ subscriptionTier: TierOptions.TOP_SECRET_SERVICE }
		);
		await issueApiKey({ userId: account.id });
		await issueApiKey({ userId: account.id, organizationId: org.id });
		const legacyToken = `ak_legacy-${crypto.randomUUID()}`;
		await db.insert(apiKey).values({ key: legacyToken, userId: account.id });

		const data = loaded(
			await invoke(load, {
				url: `http://localhost:5173/account/api?owner=${org.id}`,
				locals: locals(account)
			})
		);

		expect(data.owners.map((owner: ApiKeyOwner) => owner.id)).toEqual(['personal', org.id]);
		expect(data.owners.some((owner: ApiKeyOwner) => owner.id === memberOnly.id)).toBe(false);
		expect(data.owners[0].keys).toHaveLength(2);
		// Admins can't grant the activity log.
		expect(data.owners[1].grantableScopes).toEqual([ApiKeyScope.SECRETS_WRITE]);
		expect(data.apiKeyForm.data.owner).toBe(org.id);

		const serialized = JSON.stringify(data);
		expect(serialized).not.toContain(legacyToken);
		expect(serialized).not.toContain('keyHash');
	});
});
