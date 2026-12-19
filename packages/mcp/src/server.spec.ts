import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InMemoryTransport, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import type { Api } from './api';
import { createServer } from './server';
import type { PendingRequest } from './tools';

// Drives the real MCP server over an in-memory transport as a 2025-11-25 client would
// (initialize handshake; elicitation arrives as a server→client request).

const SECRET = 'pg-password-0123456789';

let root: string;
let clipboard: string[];
let created: Record<string, unknown>[];
let agentNames: (string | undefined)[];

const api = (agentName: () => string | undefined): Api => ({
	createSecret: async (body) => {
		agentNames.push(agentName());
		created.push(body);
		return { receiptId: 'ABCD1234', expiresAt: '2030-01-01T00:00:00.000Z' };
	},
	listSecrets: async () => ({ secrets: [] }),
	destroySecret: async () => ({ status: 'destroyed' }),
	createRequest: async () => ({ receiptId: 'REQ12345', expiresAt: '2030-01-01T00:00:00.000Z' }),
	getRequest: async () => {
		throw new Error('unused');
	},
	listRequests: async () => ({ requests: [] }),
	deleteRequest: async () => ({ status: 'deleted' })
});

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), 'scrt-mcp-server-')));
	await writeFile(join(root, '.env'), `DB_PASSWORD='${SECRET}'\n`);
	clipboard = [];
	created = [];
	agentNames = [];
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** A minimal JSON-RPC client; `onElicit` answers elicitation/create requests. */
const connect = async (
	capabilities: Record<string, unknown>,
	onElicit?: (params: { message: string }) => Record<string, unknown>,
	options: { requireConfirmation?: boolean; configError?: string } = {}
) => {
	const server = createServer({
		createApi: api,
		root,
		host: 'scrt.link',
		clipboard: async (text) => void clipboard.push(text),
		pending: new Map<string, PendingRequest>(),
		requireConfirmation: options.requireConfirmation ?? true,
		configError: options.configError
	});
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	const responses = new Map<number, (message: JSONRPCMessage) => void>();
	const elicitations: { message: string }[] = [];

	clientSide.onmessage = (message) => {
		const m = message as { id?: number; method?: string; params?: { message: string } };
		if (m.method === 'elicitation/create' && m.id !== undefined) {
			elicitations.push(m.params!);
			void clientSide.send({
				jsonrpc: '2.0',
				id: m.id,
				result: onElicit ? onElicit(m.params!) : { action: 'decline' }
			});
		} else if (m.id !== undefined && responses.has(m.id)) {
			responses.get(m.id)!(message);
		}
	};
	await server.connect(serverSide);
	await clientSide.start();

	let nextId = 1;
	const request = (method: string, params: Record<string, unknown>) =>
		new Promise<{ result?: Record<string, unknown>; error?: unknown }>((resolve) => {
			const id = nextId++;
			responses.set(id, (m) => resolve(m as never));
			void clientSide.send({ jsonrpc: '2.0', id, method, params });
		});

	await request('initialize', {
		protocolVersion: '2025-11-25',
		capabilities,
		clientInfo: { name: 'test-agent', version: '1.0.0' }
	});
	await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

	return { request, elicitations };
};

const share = { source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } };

describe('MCP wiring', () => {
	test('lists the tools with accurate hints', async () => {
		const { request } = await connect({});
		const { result } = await request('tools/list', {});
		const tools = result!.tools as { name: string; annotations?: Record<string, boolean> }[];

		expect(tools.map((t) => t.name).sort()).toEqual([
			'cancel_secret_request',
			'delete_secret',
			'list_secrets',
			'receive_secret',
			'request_secret',
			'share_secret'
		]);
		expect(tools.find((t) => t.name === 'list_secrets')!.annotations).toMatchObject({
			readOnlyHint: true
		});
		expect(tools.find((t) => t.name === 'delete_secret')!.annotations).toMatchObject({
			destructiveHint: true
		});
	});

	test('share_secret asks the user, then shares, and the result holds no secret', async () => {
		const { request, elicitations } = await connect({ elicitation: { form: {} } }, () => ({
			action: 'accept',
			content: { share: true }
		}));

		const response = await request('tools/call', { name: 'share_secret', arguments: share });

		expect(elicitations).toHaveLength(1);
		expect(elicitations[0].message).toContain('DB_PASSWORD from .env');
		expect(JSON.stringify(elicitations)).not.toContain(SECRET);

		expect(response.result!.isError).toBeFalsy();
		expect(response.result!.structuredContent).toMatchObject({ status: 'shared' });
		expect(clipboard).toHaveLength(1);
		const serialized = JSON.stringify(response);
		expect(serialized).not.toContain(SECRET);
		expect(serialized).not.toContain(clipboard[0].split('#')[1]);
		// The API learns which agent acted, for the audit log.
		expect(agentNames).toEqual(['test-agent']);
	});

	test('share_secret does nothing when the user declines', async () => {
		const { request } = await connect({ elicitation: { form: {} } }, () => ({ action: 'decline' }));

		const response = await request('tools/call', { name: 'share_secret', arguments: share });

		expect(response.result!.structuredContent).toMatchObject({ status: 'cancelled' });
		expect(created).toEqual([]);
		expect(clipboard).toEqual([]);
	});

	test('by default, refuses to share in a client that cannot ask the user', async () => {
		const { request } = await connect({});
		const response = await request('tools/call', { name: 'share_secret', arguments: share });

		expect(response.result!.isError).toBe(true);
		expect(created).toEqual([]);
		expect(clipboard).toEqual([]);
	});

	test('receive_secret is marked destructive: it writes files', async () => {
		const { request } = await connect({});
		const { result } = await request('tools/list', {});
		const tools = result!.tools as { name: string; annotations?: Record<string, boolean> }[];
		expect(tools.find((t) => t.name === 'receive_secret')!.annotations).toMatchObject({
			destructiveHint: true
		});
	});

	test('rejects a literal secret value passed as an argument', async () => {
		const { request } = await connect({});
		const response = await request('tools/call', {
			name: 'share_secret',
			arguments: { source: { type: 'text', value: SECRET } }
		});

		expect(response.error ?? response.result?.isError).toBeTruthy();
		expect(created).toEqual([]);
	});

	test('path errors come back as tool errors, not crashes', async () => {
		const { request } = await connect({});
		const response = await request('tools/call', {
			name: 'request_secret',
			arguments: { saveTo: { type: 'file', path: '../outside.txt' } }
		});

		expect(response.result!.isError).toBe(true);
		expect(JSON.stringify(response.result!.content)).toContain('not a place for a secret file');
	});

	test('without configuration, lists the tools but refuses to run them', async () => {
		// Directories (mcp.io, Glama, Smithery) start the server with no environment to
		// read its tool list.
		const configError = 'SCRT_LINK_API_KEY is not set.';
		const { request } = await connect(
			{ elicitation: { form: {} } },
			() => ({
				action: 'accept',
				content: { share: true }
			}),
			{ configError }
		);

		const { result } = await request('tools/list', {});
		expect(result!.tools).toHaveLength(6);

		for (const [name, args] of [
			['list_secrets', {}],
			['share_secret', share],
			['request_secret', { saveTo: { type: 'env', path: '.env', key: 'API_KEY' } }]
		] as const) {
			const response = await request('tools/call', { name, arguments: args });
			expect(response.result!.isError).toBe(true);
			expect(JSON.stringify(response.result!.content)).toContain(configError);
		}
		expect(created).toEqual([]);
		expect(clipboard).toEqual([]);
	});
});
