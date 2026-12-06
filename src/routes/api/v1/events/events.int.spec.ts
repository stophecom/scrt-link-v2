import { describe, expect, test } from 'vitest';

import { AuditAction } from '$lib/data/audit';
import { MembershipRole, TierOptions } from '$lib/data/enums';
import { recordAuditEvent } from '$lib/server/audit';
import { db } from '$lib/server/db';
import { apiKey } from '$lib/server/db/schema';
import { invoke } from '$test/integration/event';
import { createOrganization, createUser } from '$test/integration/factories';

const { GET } = await import('./+server');

const keyFor = async (organizationId: string | null) => {
	const user = await createUser();
	const key = `test-${crypto.randomUUID()}`;
	await db.insert(apiKey).values({ key, userId: user.id, organizationId });
	return key;
};

const orgWithEvents = async (tier: TierOptions | null, count = 0) => {
	const owner = await createUser();
	const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
		subscriptionTier: tier
	});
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
});
