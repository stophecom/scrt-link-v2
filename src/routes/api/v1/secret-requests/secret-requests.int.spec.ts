import {
	encryptResponseContent,
	exportPublicKeyJWK,
	generateAESKey,
	generateRSAKeyPair,
	importPublicKeyJWK,
	sha256Hash,
	wrapAESKeyWithRSA
} from '@scrt-link/core';
import { and, eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, auditEvent, organization, secretRequest } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createOrganization, createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const list = await import('./+server');
const single = await import('./[receiptId]/+server');

const HOUR = 60 * 60 * 1000;
const MCP_HEADERS = { 'x-scrt-client': 'mcp/0.1.0', 'x-scrt-agent': 'claude-code' };

const apiUser = async (tier: TierOptions = TierOptions.TOP_SECRET) => {
	const owner = await createUser({ subscriptionTier: tier });
	const token = `test-${crypto.randomUUID()}`;
	const [key] = await db.insert(apiKey).values({ key: token, userId: owner.id }).returning();
	return { owner, token, keyId: key.id };
};

const requestBody = async (overrides: Record<string, unknown> = {}) => {
	const { publicKey } = await generateRSAKeyPair();
	return {
		requestIdHash: await sha256Hash(crypto.randomUUID()),
		publicKey: await exportPublicKeyJWK(publicKey),
		encryptedNote: 'encrypted-note',
		expiresIn: HOUR,
		...overrides
	};
};

const auth = (token: string, agent = true) => ({
	authorization: `Bearer ${token}`,
	...(agent ? MCP_HEADERS : {})
});

const create = (token: string, body: unknown, agent = true) =>
	invoke(list.POST, { json: body, headers: auth(token, agent) });

const fetchOne = (token: string | null, receiptId: string) =>
	invoke(single.GET, {
		params: { receiptId },
		headers: token ? auth(token) : {}
	});

const remove = (token: string, receiptId: string) =>
	invoke(single.DELETE, { method: 'DELETE', params: { receiptId }, headers: auth(token) });

/** Answers a request the way the response page does, with only its public key. */
const respond = async (receiptId: string, text: string) => {
	const [row] = await db.select().from(secretRequest).where(eq(secretRequest.receiptId, receiptId));
	const publicKey = await importPublicKeyJWK(row.publicKey);
	const aesKey = await generateAESKey();
	await db
		.update(secretRequest)
		.set({
			wrappedResponseKey: await wrapAESKeyWithRSA(aesKey, publicKey),
			encryptedResponseMeta: await encryptResponseContent(JSON.stringify({ type: 'text' }), aesKey),
			encryptedResponseContent: await encryptResponseContent(text, aesKey),
			respondedAt: new Date()
		})
		.where(eq(secretRequest.id, row.id));
};

const createdReceipt = async (token: string) => {
	const response = await create(token, await requestBody());
	expect(response.status).toBe(201);
	return (await response.json()).receiptId as string;
};

describe('POST /api/v1/secret-requests', () => {
	test('requires a bearer token', async () => {
		const response = await invoke(list.POST, { json: await requestBody() });
		expect(response.status).toBe(401);
	});

	test('refuses an unknown key', async () => {
		expect((await create('ak_nope', await requestBody())).status).toBe(403);
	});

	test('refuses plans without API access or secret requests', async () => {
		const { token } = await apiUser(TierOptions.SECRET);
		expect((await create(token, await requestBody())).status).toBe(403);
	});

	test('refuses organization keys (their requests would belong to the white-label site)', async () => {
		const owner = await createUser({ subscriptionTier: TierOptions.TOP_SECRET });
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const token = `test-${crypto.randomUUID()}`;
		await db.insert(apiKey).values({ key: token, userId: owner.id, organizationId: org.id });

		expect((await create(token, await requestBody())).status).toBe(400);
	});

	test('rejects fields the agent flow never sends, such as a wrapped private key', async () => {
		const { token } = await apiUser();
		const response = await create(
			token,
			await requestBody({ encryptedPrivateKey: 'x'.repeat(200) })
		);
		expect(response.status).toBe(400);
		expect(await db.select().from(secretRequest)).toHaveLength(0);
	});

	test('rejects an expiry the plan does not offer', async () => {
		const { token } = await apiUser();
		expect((await create(token, await requestBody({ expiresIn: 123 }))).status).toBe(400);
	});

	test('stores a text-only request whose private key the client keeps', async () => {
		const { owner, token } = await apiUser();
		const body = await requestBody();
		const response = await create(token, body);

		expect(response.status).toBe(201);
		const json = await response.json();
		expect(json.receiptId).toMatch(/^[A-Za-z0-9]{8}$/);
		expect(new Date(json.expiresAt).getTime()).toBeGreaterThan(Date.now());

		const [row] = await db.select().from(secretRequest);
		expect(row).toMatchObject({
			userId: owner.id,
			requestIdHash: body.requestIdHash,
			encryptedPrivateKey: null,
			encryptedNoteForOwner: null,
			allowText: true,
			allowAttachment: false
		});
	});

	test('answers 409 for a requestIdHash already in use', async () => {
		const { token } = await apiUser();
		const body = await requestBody();
		expect((await create(token, body)).status).toBe(201);

		const duplicate = await create(token, { ...body });
		expect(duplicate.status).toBe(409);
		expect(await db.select().from(secretRequest)).toHaveLength(1);
	});

	test("records the agent in the organization's audit log", async () => {
		const { owner, token, keyId } = await apiUser(TierOptions.CONFIDENTIAL);
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});

		expect((await create(token, await requestBody())).status).toBe(201);

		const [event] = await db.select().from(auditEvent).where(eq(auditEvent.organizationId, org.id));
		expect(event).toMatchObject({
			action: AuditAction.SECRET_REQUEST_CREATED,
			actorType: 'api_key',
			apiKeyId: keyId,
			client: 'MCP (claude-code)'
		});
	});

	test("refuses agents when the member's organization turned agent access off", async () => {
		const { owner, token } = await apiUser();
		await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE,
			allowAgentAccess: false
		});

		const response = await create(token, await requestBody());
		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({ code: 'agent_access_disabled' });
		expect(await db.select().from(secretRequest)).toHaveLength(0);
	});
});

describe('GET /api/v1/secret-requests/[receiptId]', () => {
	test('requires a bearer token', async () => {
		expect((await fetchOne(null, 'whatever')).status).toBe(401);
	});

	test("hides another user's request", async () => {
		const alice = await apiUser();
		const bob = await apiUser();
		const receiptId = await createdReceipt(alice.token);

		expect((await fetchOne(bob.token, receiptId)).status).toBe(404);
	});

	test('hides requests created in the browser (the agent could not decrypt them)', async () => {
		const { owner, token } = await apiUser();
		await db.insert(secretRequest).values({
			requestIdHash: await sha256Hash('web'),
			publicKey: 'jwk',
			encryptedPrivateKey: 'wrapped-with-master-key',
			receiptId: 'WEBREQ01',
			expiresAt: new Date(Date.now() + HOUR),
			userId: owner.id
		});

		expect((await fetchOne(token, 'WEBREQ01')).status).toBe(404);
	});

	test('reports a pending request without any ciphertext', async () => {
		const { token } = await apiUser();
		const receiptId = await createdReceipt(token);

		const response = await fetchOne(token, receiptId);
		expect(response.status).toBe(200);
		const json = await response.json();
		expect(json).toMatchObject({ receiptId, status: 'pending' });
		expect(json.response).toBeUndefined();
	});

	test('returns the encrypted answer once, and marks it viewed', async () => {
		const { token } = await apiUser();
		const receiptId = await createdReceipt(token);
		await respond(receiptId, 'hunter2');

		const response = await fetchOne(token, receiptId);
		const json = await response.json();
		expect(json.status).toBe('responded');
		expect(json.response).toMatchObject({
			wrappedResponseKey: expect.any(String),
			encryptedResponseContent: expect.any(String)
		});
		// The server only ever holds ciphertext.
		expect(JSON.stringify(json)).not.toContain('hunter2');

		const [row] = await db
			.select()
			.from(secretRequest)
			.where(eq(secretRequest.receiptId, receiptId));
		expect(row.viewedAt).toBeInstanceOf(Date);
	});

	test('reports an expired request', async () => {
		const { token } = await apiUser();
		const receiptId = await createdReceipt(token);
		await db
			.update(secretRequest)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(secretRequest.receiptId, receiptId));

		expect(await (await fetchOne(token, receiptId)).json()).toMatchObject({ status: 'expired' });
	});
});

describe('GET /api/v1/secret-requests', () => {
	test("lists only the key owner's agent requests, as metadata", async () => {
		const alice = await apiUser();
		const bob = await apiUser();
		const receiptId = await createdReceipt(alice.token);
		await createdReceipt(bob.token);
		await respond(receiptId, 'hunter2');

		const response = await invoke(list.GET, { headers: auth(alice.token) });
		const json = await response.json();

		expect(json.requests).toHaveLength(1);
		expect(json.requests[0]).toMatchObject({ receiptId, status: 'responded' });
		expect(Object.keys(json.requests[0]).sort()).toEqual(
			['createdAt', 'expiresAt', 'receiptId', 'respondedAt', 'status'].sort()
		);
	});
});

describe('DELETE /api/v1/secret-requests/[receiptId]', () => {
	test('deletes the request and records it', async () => {
		const { owner, token } = await apiUser(TierOptions.CONFIDENTIAL);
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const receiptId = await createdReceipt(token);

		expect((await remove(token, receiptId)).status).toBe(200);
		expect(await db.select().from(secretRequest)).toHaveLength(0);

		const events = await db
			.select({ action: auditEvent.action })
			.from(auditEvent)
			.where(
				and(
					eq(auditEvent.organizationId, org.id),
					eq(auditEvent.action, AuditAction.SECRET_REQUEST_DELETED)
				)
			);
		expect(events).toHaveLength(1);
	});

	test("can't delete someone else's request", async () => {
		const alice = await apiUser();
		const bob = await apiUser();
		const receiptId = await createdReceipt(alice.token);

		expect((await remove(bob.token, receiptId)).status).toBe(404);
		expect(await db.select().from(secretRequest)).toHaveLength(1);
	});

	test('still works for agents after the organization turned agent access off', async () => {
		// Turning agents off must not strand requests they already made: cleanup stays possible.
		const { owner, token } = await apiUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const receiptId = await createdReceipt(token);
		await db
			.update(organization)
			.set({ allowAgentAccess: false })
			.where(eq(organization.id, org.id));

		expect((await fetchOne(token, receiptId)).status).toBe(403);
		expect((await remove(token, receiptId)).status).toBe(200);
	});
});
