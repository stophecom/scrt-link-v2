import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { authenticateApiKey } from '#lib/server/api-auth.ts';
import { hashApiKey } from '#lib/server/api-keys.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, membership } from '#lib/server/db/schema.ts';
import { createOrganization, createUser, issueApiKey } from '#test/integration/factories.ts';

const request = (token: string) =>
	new Request('http://localhost/api/v1/secrets', { headers: { authorization: `Bearer ${token}` } });

const premiumUser = () => createUser({ subscriptionTier: TierOptions.TOP_SECRET_SERVICE });

const keyRow = async (id: string) => (await db.select().from(apiKey).where(eq(apiKey.id, id)))[0];

describe('authenticateApiKey', () => {
	test('stores only the hash of a new key and authenticates it', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id });

		const row = await keyRow(created.id);
		expect(row.key).toBeNull();
		expect(row.keyHash).toBe(await hashApiKey(created.token));
		expect(row.keyHint).toBe(`ak_…${created.token.slice(-4)}`);

		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(result.ok && result.auth.user?.id).toBe(owner.id);
	});

	test('refuses unknown and revoked keys alike', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id });
		await db.update(apiKey).set({ revoked: true }).where(eq(apiKey.id, created.id));

		for (const token of [created.token, 'ak_unknown']) {
			const result = await authenticateApiKey(request(token), { scope: ApiKeyScope.SECRETS_WRITE });
			expect(result).toMatchObject({ ok: false, status: 403, body: { error: 'Invalid API key.' } });
		}
	});

	test('refuses an expired key with its own code', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id, expiresInDays: 30 });
		await db
			.update(apiKey)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(apiKey.id, created.id));

		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(result).toMatchObject({ ok: false, status: 403, body: { code: 'api_key_expired' } });
	});

	test('refuses a scope the key was not granted', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id, scopes: [ApiKeyScope.SECRETS_WRITE] });

		const denied = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.REQUESTS_READ
		});
		expect(denied).toMatchObject({ ok: false, status: 403, body: { code: 'insufficient_scope' } });

		const allowed = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(allowed.ok).toBe(true);
	});

	test("leaves a scope an organization key can't hold to the endpoint's own check", async () => {
		const owner = await premiumUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const created = await issueApiKey({ userId: owner.id, organizationId: org.id });

		// Endpoints answer "needs a personal API key", as before scopes existed.
		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_READ
		});
		expect(result.ok && result.auth.organizationId).toBe(org.id);
	});

	test('refuses a personal key whose owner is gone', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id });
		// Account deletion removes personal keys; this covers a row left behind anyway.
		await db.update(apiKey).set({ userId: null }).where(eq(apiKey.id, created.id));

		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(result).toMatchObject({ ok: false, status: 403, body: { error: 'Invalid API key.' } });
	});

	test('records use at most hourly', async () => {
		const owner = await premiumUser();
		const created = await issueApiKey({ userId: owner.id });
		expect((await keyRow(created.id)).lastUsedAt).toBeNull();

		await authenticateApiKey(request(created.token), { scope: ApiKeyScope.SECRETS_WRITE });
		const firstUse = (await keyRow(created.id)).lastUsedAt;
		expect(firstUse).toBeInstanceOf(Date);

		await authenticateApiKey(request(created.token), { scope: ApiKeyScope.SECRETS_WRITE });
		expect((await keyRow(created.id)).lastUsedAt).toEqual(firstUse);
	});

	test('records no use for a request it refuses', async () => {
		const owner = await premiumUser();
		await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			requireMfa: true
		});
		const created = await issueApiKey({ userId: owner.id });

		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(result.ok).toBe(false);
		expect((await keyRow(created.id)).lastUsedAt).toBeNull();
	});
});

describe('organization keys whose creator left the organization', () => {
	const setup = async () => {
		const creator = await premiumUser();
		const owner = await premiumUser();
		const org = await createOrganization(
			[
				{ userId: owner.id, role: MembershipRole.OWNER },
				{ userId: creator.id, role: MembershipRole.ADMIN }
			],
			{ subscriptionTier: TierOptions.TOP_SECRET_SERVICE }
		);
		const created = await issueApiKey({ userId: creator.id, organizationId: org.id });
		await db
			.delete(membership)
			.where(and(eq(membership.userId, creator.id), eq(membership.organizationId, org.id)));
		return { creator, org, created };
	};

	test('are no longer attributed to the former member', async () => {
		const { org, created } = await setup();

		const result = await authenticateApiKey(request(created.token), {
			scope: ApiKeyScope.SECRETS_WRITE
		});
		expect(result.ok && result.auth.organizationId).toBe(org.id);
		expect(result.ok && result.auth.user).toBeNull();
	});

	test("ignore the former member's two-factor and agent rules", async () => {
		const { creator, created } = await setup();
		// The former member's other organization requires 2FA and refuses agents.
		await createOrganization([{ userId: creator.id, role: MembershipRole.MEMBER }], {
			requireMfa: true,
			allowAgentAccess: false
		});

		const agentRequest = new Request('http://localhost/api/v1/secrets', {
			headers: { authorization: `Bearer ${created.token}`, 'x-scrt-client': 'mcp/0.1.0' }
		});
		const result = await authenticateApiKey(agentRequest, { scope: ApiKeyScope.SECRETS_WRITE });
		expect(result.ok).toBe(true);
	});
});

describe('keys from before hashing and scopes', () => {
	test('a plaintext key without scopes keeps full access and is hashed on first use', async () => {
		const owner = await premiumUser();
		const token = `ak_legacy-${crypto.randomUUID()}`;
		const [legacy] = await db.insert(apiKey).values({ key: token, userId: owner.id }).returning();

		for (const scope of [
			ApiKeyScope.SECRETS_READ,
			ApiKeyScope.SECRETS_WRITE,
			ApiKeyScope.REQUESTS_READ,
			ApiKeyScope.REQUESTS_WRITE
		]) {
			expect((await authenticateApiKey(request(token), { scope })).ok).toBe(true);
		}

		const row = await keyRow(legacy.id);
		expect(row.keyHash).toBe(await hashApiKey(token));
		expect(row.keyHint).toBe(`ak_…${token.slice(-4)}`);
		// Kept for a deployment from before hashing (rollout, rollback).
		expect(row.key).toBe(token);
	});

	test("the migration's SQL hash matches the app's", async () => {
		const token = `ak_${crypto.randomUUID()}ü`;
		const [row] = await db.execute<{ hash: string }>(
			sql`SELECT encode(sha256(convert_to(${token}, 'UTF8')), 'hex') AS hash`
		);
		expect(row.hash).toBe(await hashApiKey(token));
	});
});
