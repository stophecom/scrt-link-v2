import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { decryptString, SECRET_ID_LENGTH, sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { defaultExpiresIn, expiresInOptions } from '#lib/data/secretSettings.ts';
import { DAY } from '#lib/data/units.ts';
import { sealTextSecret } from '#lib/mcp-app/seal.ts';
import { db } from '#lib/server/db/index.ts';
import { secret, type User } from '#lib/server/db/schema.ts';
import { CREATE_SECRET_VIEW_URI } from '#lib/server/mcp-app.ts';
import {
	createAuthorizationCode,
	exchangeToken,
	mcpResourceUrl,
	registerClient
} from '#lib/server/oauth.ts';
import { invoke } from '#test/integration/event.ts';
import { createOrganization, createSecret, createUser } from '#test/integration/factories.ts';

const endpoint = await import('./+server');

const ORIGIN = 'http://localhost:5173';
const SECRET = 'correct horse battery staple';

// Routes the MCP client's HTTP requests straight into the route handlers.
const handlerFetch: typeof fetch = async (input, init) => {
	const method = (init?.method ?? 'GET') as 'GET' | 'POST' | 'DELETE';
	const handler = { GET: endpoint.GET, POST: endpoint.POST, DELETE: endpoint.DELETE }[method];
	return invoke(handler, {
		url: String(input),
		method,
		headers: Object.fromEntries(new Headers(init?.headers)),
		json: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
	});
};

/** An access token for `account`, issued the way the OAuth flow issues it. */
const accessTokenFor = async (account: User) => {
	const client = await registerClient({ redirect_uris: ['https://claude.ai/callback'] });
	const verifier = 'test-verifier-with-enough-characters-to-be-a-valid-pkce-verifier';
	const challenge = Buffer.from(
		await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
	).toString('base64url');
	const code = await createAuthorizationCode(
		{
			clientId: client.client_id,
			clientName: null,
			redirectUri: 'https://claude.ai/callback',
			codeChallenge: challenge,
			state: null,
			resource: mcpResourceUrl(ORIGIN)
		},
		account.id
	);
	const tokens = await exchangeToken(
		new URLSearchParams({
			grant_type: 'authorization_code',
			client_id: client.client_id,
			code,
			code_verifier: verifier
		})
	);
	return tokens.access_token;
};

/** An MCP client signed in as a new account (free plan unless `tier` is given). */
const connect = async (tier: TierOptions = TierOptions.CONFIDENTIAL) => {
	const account = await createUser({ subscriptionTier: tier });
	const client = new Client({ name: 'test-host', version: '1.0.0' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), {
			fetch: handlerFetch,
			requestInit: { headers: { authorization: `Bearer ${await accessTokenFor(account)}` } }
		})
	);
	return Object.assign(client, { account });
};

const textOf = (result: { content?: unknown }) => JSON.stringify(result.content ?? []);

describe('/api/mcp', () => {
	test('offers create_secret and list_secrets to the model, store_secret to the app only', async () => {
		const client = await connect();
		const { tools } = await client.listTools();
		const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

		expect(byName.create_secret._meta).toMatchObject({
			ui: { resourceUri: CREATE_SECRET_VIEW_URI, visibility: ['model', 'app'] }
		});
		// No field the model could put a secret in.
		expect(Object.keys(byName.create_secret.inputSchema.properties ?? {})).toEqual(['publicNote']);
		expect(byName.store_secret._meta).toMatchObject({
			ui: { resourceUri: CREATE_SECRET_VIEW_URI, visibility: ['app'] }
		});
		expect(byName.list_secrets.annotations).toMatchObject({ readOnlyHint: true });
	});

	test('create_secret returns the form settings of the plan and no secret material', async () => {
		const free = await connect();
		const result = await free.callTool({
			name: 'create_secret',
			arguments: { publicNote: '  Wi-Fi for the office  ' }
		});

		expect(result.isError).toBeFalsy();
		expect(result.structuredContent).toEqual({
			origin: ORIGIN,
			publicNote: 'Wi-Fi for the office',
			maxLength: 150,
			passwordAllowed: false,
			expirationOptions: [],
			defaultExpiresIn
		});
		expect(textOf(result)).toContain('You will not see the secret or the link');

		const paid = await connect(TierOptions.SECRET);
		const paidResult = await paid.callTool({ name: 'create_secret', arguments: {} });
		expect(paidResult.structuredContent).toMatchObject({
			maxLength: 100_000,
			passwordAllowed: true,
			expirationOptions: expiresInOptions
		});
	});

	test('serves the view as a self-contained MCP App resource', async () => {
		const client = await connect();
		const { contents } = await client.readResource({ uri: CREATE_SECRET_VIEW_URI });
		const [view] = contents;

		expect(view.mimeType).toBe(RESOURCE_MIME_TYPE);
		const html = 'text' in view ? view.text : '';
		expect(html).toContain('<form id="create"');
		// The bundled script is inlined, and it stores through the app-only tool.
		expect(html).toContain('store_secret');
		expect(html).not.toContain('/*__SCRIPT__*/');
		expect(html).not.toMatch(/<script[^>]+src=/);
		expect(view._meta).toMatchObject({
			ui: { csp: { connectDomains: [] }, permissions: { clipboardWrite: {} } }
		});
	});

	test('store_secret stores ciphertext that opens with the link, and never returns the link', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, publicNote: 'Wi-Fi' }
		});

		expect(result.isError).toBeFalsy();
		const masterKey = sealed.link.split('#')[1];
		expect(textOf(result)).not.toContain(masterKey);
		expect(JSON.stringify(result.structuredContent)).not.toContain(masterKey);

		const [row] = await db
			.select()
			.from(secret)
			.where(eq(secret.secretIdHash, await sha256Hash(masterKey.substring(SECRET_ID_LENGTH))));
		expect(row).toMatchObject({
			userId: client.account.id,
			publicNote: 'Wi-Fi',
			passwordHash: null,
			viewLimit: 1,
			receiptId: (result.structuredContent as { receiptId: string }).receiptId
		});
		expect(await decryptString(row.content!, masterKey)).toBe(SECRET);
		expect(row.content).not.toContain(SECRET);
	});

	test('store_secret records the secret in the organization whose plan the member uses', async () => {
		const client = await connect();
		const org = await createOrganization(
			[{ userId: client.account.id, role: MembershipRole.OWNER }],
			{ subscriptionTier: TierOptions.SECRET_SERVICE }
		);
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });

		const result = await client.callTool({ name: 'store_secret', arguments: sealed.body });

		expect(result.isError).toBeFalsy();
		const [row] = await db
			.select({ organizationId: secret.organizationId })
			.from(secret)
			.where(eq(secret.userId, client.account.id));
		expect(row.organizationId).toBe(org.id);
	});

	test('store_secret refuses options the plan lacks, and stores nothing', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN, password: 'hunter22' });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, password: 'hunter22' }
		});

		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain('password');
		expect(result.structuredContent).toEqual({ code: 'plan_option' });
		expect(await db.select().from(secret)).toHaveLength(0);
	});

	test('store_secret keeps one view, and takes a password and expiration on a paid plan', async () => {
		const client = await connect(TierOptions.SECRET);
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN, password: 'hunter22' });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, password: 'hunter22', expiresIn: DAY, viewLimit: 100 }
		});

		expect(result.isError).toBeFalsy();
		const [row] = await db
			.select()
			.from(secret)
			.where(eq(secret.secretIdHash, sealed.body.secretIdHash));
		expect(row.passwordHash).toBeTruthy();
		expect(row.viewLimit).toBe(1);
		expect(Math.abs(row.expiresAt.getTime() - Date.now() - DAY)).toBeLessThan(60_000);
		// Two layers: the link key, then the password.
		const masterKey = sealed.link.split('#')[1];
		const inner = await decryptString(row.content!, masterKey);
		expect(await decryptString(inner, 'hunter22')).toBe(SECRET);
	});

	test('list_secrets lists the secrets of the account, without links', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });
		const stored = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, publicNote: 'Wi-Fi' }
		});

		const result = await client.callTool({ name: 'list_secrets', arguments: {} });
		expect(result.structuredContent).toEqual({
			secrets: [
				expect.objectContaining({
					receiptId: (stored.structuredContent as { receiptId: string }).receiptId,
					publicNote: 'Wi-Fi',
					status: 'waiting',
					openedAt: null
				})
			]
		});
		expect(textOf(result)).not.toContain(sealed.link.split('#')[1]);

		// Another account sees none of them.
		const other = await connect();
		const otherResult = await other.callTool({ name: 'list_secrets', arguments: {} });
		expect(otherResult.structuredContent).toEqual({ secrets: [] });
	});

	test('list_secrets tells opened secrets from deleted ones', async () => {
		const client = await connect();
		const openedAt = new Date();
		// Opening keeps the ciphertext (the cleanup job deletes it); deleting wipes it.
		await createSecret({ userId: client.account.id, receiptId: 'OPENED01', retrievedAt: openedAt });
		await createSecret({
			userId: client.account.id,
			receiptId: 'DELETED1',
			retrievedAt: new Date(),
			meta: null,
			content: null
		});

		const result = await client.callTool({ name: 'list_secrets', arguments: {} });
		const { secrets } = result.structuredContent as {
			secrets: { receiptId: string; status: string; openedAt: string | null }[];
		};
		expect(secrets).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					receiptId: 'OPENED01',
					status: 'opened',
					openedAt: openedAt.toISOString()
				}),
				expect.objectContaining({ receiptId: 'DELETED1', status: 'deleted', openedAt: null })
			])
		);
	});

	test('store_secret rejects malformed ciphertext and stores nothing', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, publicKey: 'not a key' }
		});

		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ code: 'invalid' });
		expect(await db.select().from(secret)).toHaveLength(0);
	});

	test('answers CORS preflights and adds CORS headers', async () => {
		const preflight = await invoke(endpoint.OPTIONS, {
			url: `${ORIGIN}/api/mcp`,
			method: 'OPTIONS'
		});
		expect(preflight.status).toBe(204);
		expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

		const account = await createUser();
		const response = await handlerFetch(`${ORIGIN}/api/mcp`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream',
				authorization: `Bearer ${await accessTokenFor(account)}`
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-06-18',
					capabilities: {},
					clientInfo: { name: 'test', version: '1' }
				}
			})
		});
		expect(response.status).toBe(200);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
	});
});
