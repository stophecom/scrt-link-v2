import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { recordAuditEvent } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, membership } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createOrganization, createUser, issueApiKey } from '#test/integration/factories.ts';

const { GET } = await import('./+server');

const owners = new Map<string, string>();

/** An API key; for an org, created by its owner unless `creatorId` says otherwise. */
const keyFor = async (organizationId: string | null, creatorId?: string) => {
	const userId =
		creatorId ??
		(organizationId ? owners.get(organizationId) : undefined) ??
		(await createUser()).id;
	const key = `test-${crypto.randomUUID()}`;
	await db.insert(apiKey).values({ key, userId, organizationId });
	return key;
};

const orgWithEvents = async (tier: TierOptions | null, count = 0) => {
	const owner = await createUser();
	const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
		subscriptionTier: tier
	});
	owners.set(org.id, owner.id);
	for (let i = 0; i < count; i++) {
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_CREATED,
			actor: { type: 'system' },
			target: { type: 'secret', id: `r${i}` },
			occurredAt: new Date(Date.now() - (count - i) * 1000)
		});
	}
	return org;
};

const fetchEvents = (key: string | null, query = '') =>
	invoke(GET, {
		url: `http://localhost:5173/api/v1/events${query}`,
		headers: key ? { authorization: `Bearer ${key}` } : {}
	});

describe('GET /api/v1/events', () => {
	test('requires a bearer token', async () => {
		expect((await fetchEvents(null)).status).toBe(401);
	});

	test('refuses personal keys', async () => {
		expect((await fetchEvents(await keyFor(null))).status).toBe(403);
	});

	test("refuses org keys when the org's plan has no audit log", async () => {
		const org = await orgWithEvents(null);
		expect((await fetchEvents(await keyFor(org.id))).status).toBe(403);
	});

	test('refuses Secret Service: its audit log has no API access', async () => {
		const org = await orgWithEvents(TierOptions.SECRET_SERVICE);
		expect((await fetchEvents(await keyFor(org.id))).status).toBe(403);
	});

	test('refuses keys created by admins: the log is for owners only', async () => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 1);
		const admin = await createUser();
		await db
			.insert(membership)
			.values({ userId: admin.id, organizationId: org.id, role: MembershipRole.ADMIN });

		expect((await fetchEvents(await keyFor(org.id, admin.id))).status).toBe(403);
	});

	test('refuses keys whose creator is no longer an owner', async () => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 1);
		const key = await keyFor(org.id);
		await db
			.update(membership)
			.set({ role: MembershipRole.MEMBER })
			.where(eq(membership.organizationId, org.id));

		expect((await fetchEvents(key)).status).toBe(403);
	});

	test("pages through the org's events, newest first, and nobody else's", async () => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 3);
		await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 2);
		const key = await keyFor(org.id);

		const first = await (await fetchEvents(key, '?limit=2')).json();
		expect(first.events.map((e: { target: { id: string } }) => e.target.id)).toEqual(['r2', 'r1']);
		expect(first.nextCursor).toBeTruthy();

		const second = await (
			await fetchEvents(key, `?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`)
		).json();
		expect(second.events.map((e: { target: { id: string } }) => e.target.id)).toEqual(['r0']);
		expect(second.nextCursor).toBeNull();
	});

	test('needs the audit:read scope on keys that have scopes', async () => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 1);
		const userId = owners.get(org.id)!;

		const withoutScope = await issueApiKey({
			userId,
			organizationId: org.id,
			scopes: [ApiKeyScope.SECRETS_WRITE]
		});
		const denied = await fetchEvents(withoutScope.token);
		expect(denied.status).toBe(403);
		expect((await denied.json()).code).toBe('insufficient_scope');

		const withScope = await issueApiKey({
			userId,
			organizationId: org.id,
			scopes: [ApiKeyScope.AUDIT_READ]
		});
		expect((await fetchEvents(withScope.token)).status).toBe(200);
	});

	test.each([
		['since=yesterday'],
		['until=not-a-date'],
		['category=secrets'],
		['action=secret.read'],
		['site=both'],
		['actor=' + 'a'.repeat(321)],
		['limit=ten'],
		['limit=0'],
		['cursor=garbage']
	])('refuses an invalid filter (%s) instead of ignoring it', async (query) => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 1);
		const response = await fetchEvents(await keyFor(org.id), `?${query}`);

		expect(response.status).toBe(400);
		const json = await response.json();
		expect(json.error).toBe('Invalid request');
		expect(json.issues.fieldErrors).toBeTruthy();
	});

	test('clamps a limit above the maximum', async () => {
		const org = await orgWithEvents(TierOptions.TOP_SECRET_SERVICE, 1);
		expect((await fetchEvents(await keyFor(org.id), '?limit=1000')).status).toBe(200);
	});
});
