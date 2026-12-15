import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { decryptString, SECRET_ID_LENGTH, sha256Hash } from '@scrt-link/core';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import { sealTextSecret } from '#lib/mcp-app/seal.ts';
import { db } from '#lib/server/db/index.ts';
import { secret } from '#lib/server/db/schema.ts';
import { CREATE_SECRET_VIEW_URI } from '#lib/server/mcp-app.ts';
import { invoke } from '#test/integration/event.ts';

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

const connect = async () => {
	const client = new Client({ name: 'test-host', version: '1.0.0' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), { fetch: handlerFetch })
	);
	return client;
};

const textOf = (result: { content?: unknown }) => JSON.stringify(result.content ?? []);

describe('/api/mcp', () => {
	test('offers create_secret to the model and store_secret to the app only', async () => {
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
	});

	test('create_secret returns the form settings and no secret material', async () => {
		const client = await connect();
		const result = await client.callTool({
			name: 'create_secret',
			arguments: { publicNote: '  Wi-Fi for the office  ' }
		});

		expect(result.isError).toBeFalsy();
		expect(result.structuredContent).toEqual({
			origin: ORIGIN,
			publicNote: 'Wi-Fi for the office',
			maxLength: 150,
			expiresIn: defaultExpiresIn
		});
		expect(textOf(result)).toContain('You will not see the secret or the link');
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
			userId: null,
			publicNote: 'Wi-Fi',
			passwordHash: null,
			viewLimit: 1,
			receiptId: (result.structuredContent as { receiptId: string }).receiptId
		});
		expect(await decryptString(row.content!, masterKey)).toBe(SECRET);
		expect(row.content).not.toContain(SECRET);
	});

	test('store_secret keeps anonymous limits even if more options are sent', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, password: 'hunter22', expiresIn: 1000, viewLimit: 100 }
		});

		expect(result.isError).toBeFalsy();
		const [row] = await db
			.select()
			.from(secret)
			.where(eq(secret.secretIdHash, sealed.body.secretIdHash));
		expect(row.passwordHash).toBeNull();
		expect(row.viewLimit).toBe(1);
		const lifetime = row.expiresAt.getTime() - Date.now();
		expect(Math.abs(lifetime - defaultExpiresIn)).toBeLessThan(60_000);
	});

	test('store_secret rejects malformed ciphertext and stores nothing', async () => {
		const client = await connect();
		const sealed = await sealTextSecret(SECRET, { origin: ORIGIN });

		const result = await client.callTool({
			name: 'store_secret',
			arguments: { ...sealed.body, publicKey: 'not a key' }
		});

		expect(result.isError).toBe(true);
		expect(await db.select().from(secret)).toHaveLength(0);
	});

	test('answers CORS preflights and adds CORS headers', async () => {
		const preflight = await invoke(endpoint.OPTIONS, {
			url: `${ORIGIN}/api/mcp`,
			method: 'OPTIONS'
		});
		expect(preflight.status).toBe(204);
		expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

		const response = await handlerFetch(`${ORIGIN}/api/mcp`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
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
