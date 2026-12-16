import { exportPublicKey, generateKeyPair, sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, auditEvent, secret } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createOrganization, createSecret, createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const killSwitch = vi.hoisted(() => ({ disabled: false }));
vi.mock('#lib/server/agent-kill-switch.ts', () => ({
	isAgentAccessDisabledGlobally: () => killSwitch.disabled
}));

const secrets = await import('./+server');
const single = await import('./[id]/+server');

afterEach(() => {
	killSwitch.disabled = false;
});

const MCP_HEADERS = { 'x-scrt-client': 'mcp/0.1.0', 'x-scrt-agent': 'cursor' };

const apiUser = async (tier: TierOptions = TierOptions.TOP_SECRET) => {
	const owner = await createUser({ subscriptionTier: tier });
	const token = `test-${crypto.randomUUID()}`;
	const [key] = await db.insert(apiKey).values({ key: token, userId: owner.id }).returning();
	return { owner, token, keyId: key.id };
};

const secretBody = async () => {
	const { publicKey } = await generateKeyPair();
	return {
		secretIdHash: await sha256Hash(crypto.randomUUID()),
		publicKey: await exportPublicKey(publicKey),
		meta: 'encrypted-meta',
		content: 'encrypted-content',
		expiresIn: defaultExpiresIn,
		viewLimit: 1
	};
};

const create = async (token: string, agent: boolean) => {
	const body = await secretBody();
	return invoke(secrets.POST, {
		json: body,
		headers: {
			authorization: `Bearer ${token}`,
			'x-checksum': await sha256Hash(JSON.stringify(body)),
			...(agent ? MCP_HEADERS : {})
		}
	});
};

describe('POST /api/v1/secrets from an agent', () => {
	test('labels the audit event with the agent', async () => {
		const { owner, token } = await apiUser(TierOptions.CONFIDENTIAL);
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});

		expect((await create(token, true)).status).toBe(200);

		const [event] = await db.select().from(auditEvent).where(eq(auditEvent.organizationId, org.id));
		expect(event).toMatchObject({ action: AuditAction.SECRET_CREATED, client: 'MCP (cursor)' });
	});

	test('is refused when an organization of the key owner turned agent access off', async () => {
		const { owner, token } = await apiUser();
		await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			allowAgentAccess: false
		});

		const response = await create(token, true);
		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({ code: 'agent_access_disabled' });
		// Plain API use is a separate decision and keeps working.
		expect((await create(token, false)).status).toBe(200);
	});

	test('is refused for an organization key when its organization turned agent access off', async () => {
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE,
			allowAgentAccess: false
		});
		const token = `test-${crypto.randomUUID()}`;
		await db.insert(apiKey).values({ key: token, userId: owner.id, organizationId: org.id });

		expect((await create(token, true)).status).toBe(403);
	});

	test('is refused everywhere while the global kill switch is on', async () => {
		const { token } = await apiUser();
		killSwitch.disabled = true;

		expect((await create(token, true)).status).toBe(403);
		expect((await create(token, false)).status).toBe(200);
	});
});

describe('GET /api/v1/secrets', () => {
	test('requires a valid key', async () => {
		expect((await invoke(secrets.GET, {})).status).toBe(401);
		expect(
			(await invoke(secrets.GET, { headers: { authorization: 'Bearer ak_nope' } })).status
		).toBe(403);
	});

	test("lists the key owner's main-site secrets as metadata only", async () => {
		const { owner, token } = await apiUser();
		const other = await createUser();
		await createSecret({ userId: owner.id, receiptId: 'MINE0001', publicNote: 'from a person' });
		await createSecret({ userId: other.id, receiptId: 'THEIRS01' });

		const response = await invoke(secrets.GET, { headers: { authorization: `Bearer ${token}` } });
		const json = await response.json();

		expect(json.secrets).toHaveLength(1);
		expect(json.secrets[0]).toMatchObject({ receiptId: 'MINE0001', status: 'active' });
		// Notes are free text written by people: never handed to an agent.
		expect(JSON.stringify(json)).not.toContain('from a person');
		expect(JSON.stringify(json)).not.toContain('encrypted-content');
	});
});

describe('GET /api/v1/secrets: status', () => {
	test('tells viewed secrets from ones the owner destroyed', async () => {
		const { owner, token } = await apiUser();
		// Viewing keeps the ciphertext (the cleanup job deletes it); destroying wipes it.
		await createSecret({ userId: owner.id, receiptId: 'VIEWED01', retrievedAt: new Date() });
		await createSecret({
			userId: owner.id,
			receiptId: 'BURNED01',
			retrievedAt: new Date(),
			meta: null,
			content: null
		});
		await createSecret({
			userId: owner.id,
			receiptId: 'EXPIRED1',
			expiresAt: new Date(Date.now() - 1000)
		});

		const response = await invoke(secrets.GET, { headers: { authorization: `Bearer ${token}` } });
		const statuses = Object.fromEntries(
			(await response.json()).secrets.map((s: { receiptId: string; status: string }) => [
				s.receiptId,
				s.status
			])
		);

		expect(statuses).toEqual({ VIEWED01: 'viewed', BURNED01: 'destroyed', EXPIRED1: 'expired' });
	});
});

describe('DELETE /api/v1/secrets/[id] with an API key', () => {
	const destroy = (token: string, receiptId: string) =>
		invoke(single.DELETE, {
			method: 'DELETE',
			params: { id: receiptId },
			headers: { authorization: `Bearer ${token}`, ...MCP_HEADERS }
		});

	test("destroys the key owner's secret", async () => {
		const { owner, token } = await apiUser();
		await createSecret({ userId: owner.id, receiptId: 'MINE0002' });

		expect((await destroy(token, 'MINE0002')).status).toBe(200);

		const [row] = await db.select().from(secret).where(eq(secret.receiptId, 'MINE0002'));
		expect(row).toMatchObject({ content: null, meta: null });
		expect(row.retrievedAt).toBeInstanceOf(Date);
	});

	test("can't destroy someone else's secret", async () => {
		const { token } = await apiUser();
		const other = await createUser();
		await createSecret({ userId: other.id, receiptId: 'THEIRS02' });

		expect((await destroy(token, 'THEIRS02')).status).toBe(404);
		const [row] = await db.select().from(secret).where(eq(secret.receiptId, 'THEIRS02'));
		expect(row.content).toBe('encrypted-content');
	});
});
