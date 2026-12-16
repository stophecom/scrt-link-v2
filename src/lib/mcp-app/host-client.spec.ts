// HostClient against the official MCP Apps host implementation (AppBridge of
// @modelcontextprotocol/ext-apps), connected in memory instead of through postMessage.

import type { JSONRPCMessage, Transport } from '@modelcontextprotocol/client';
import { AppBridge } from '@modelcontextprotocol/ext-apps/app-bridge';
import { describe, expect, test, vi } from 'vitest';

import { HostClient, HostError, type HostPort, parentWindowPort } from './host-client.ts';

// Delivers on a later task, like postMessage.
const later = (fn: () => void) => {
	setTimeout(fn, 0);
};

/** A HostPort for the client and a Transport for the bridge, wired to each other. */
const pair = () => {
	let toClient: ((message: unknown) => void) | undefined;
	const transport: Transport = {
		start: async () => {},
		close: async () => {},
		send: async (message) => later(() => toClient?.(structuredClone(message)))
	};
	const toHost = (message: unknown) =>
		later(() => transport.onmessage?.(structuredClone(message) as JSONRPCMessage));
	const port: HostPort = { hello: toHost, send: toHost, listen: (handler) => (toClient = handler) };
	return { transport, port };
};

const hostContext = { theme: 'dark' as const, locale: 'de-CH', displayMode: 'inline' as const };

const connect = async (capabilities: Record<string, object> = { serverTools: {} }) => {
	const { transport, port } = pair();
	const bridge = new AppBridge(null, { name: 'test host', version: '1' }, capabilities, {
		hostContext
	});
	const initialized = new Promise<void>((resolve) => (bridge.oninitialized = () => resolve()));
	await bridge.connect(transport);
	const client = new HostClient({ name: 'test view', version: '1' }, port);
	await client.connect({ autoResize: false });
	await initialized;
	return { bridge, client };
};

describe('HostClient', () => {
	test('completes the handshake and takes the host context and capabilities', async () => {
		const { client } = await connect({ serverTools: {}, openLinks: {} });
		expect(client.hostContext).toMatchObject(hostContext);
		expect(client.hostCapabilities).toMatchObject({ serverTools: {}, openLinks: {} });
	});

	test('receives the tool result', async () => {
		const { bridge, client } = await connect();
		const received = new Promise((resolve) => (client.ontoolresult = resolve));
		await bridge.sendToolResult({ content: [], structuredContent: { origin: 'https://x' } });
		expect(await received).toMatchObject({ structuredContent: { origin: 'https://x' } });
	});

	test('calls server tools through the host, error results included', async () => {
		const { bridge, client } = await connect();
		bridge.oncalltool = async ({ name, arguments: args }) => ({
			content: [{ type: 'text', text: `${name}:${JSON.stringify(args)}` }],
			structuredContent: { code: 'rate_limited' },
			isError: true
		});
		const result = await client.callServerTool('store_secret', { content: 'ciphertext' });
		expect(result).toEqual({
			content: [{ type: 'text', text: 'store_secret:{"content":"ciphertext"}' }],
			structuredContent: { code: 'rate_limited' },
			isError: true
		});
	});

	test('rejects with a HostError when the host fails the call', async () => {
		const { bridge, client } = await connect();
		bridge.oncalltool = async () => {
			throw new Error('Unauthorized');
		};
		const error = await client.callServerTool('store_secret', {}).catch((e) => e);
		expect(error).toBeInstanceOf(HostError);
		expect(error.message).toContain('Unauthorized');
	});

	test('merges host context changes', async () => {
		const { bridge, client } = await connect();
		const changed = new Promise((resolve) => (client.onhostcontextchanged = resolve));
		bridge.setHostContext({ ...hostContext, theme: 'light' });
		expect(await changed).toMatchObject({ theme: 'light', locale: 'de-CH' });
	});

	test('answers teardown requests', async () => {
		const { bridge } = await connect();
		await expect(bridge.teardownResource({})).resolves.toEqual({});
	});

	test('sends model context and links only when the host supports them', async () => {
		const plain = await connect();
		const onContext = vi.fn(async () => ({}));
		plain.bridge.onupdatemodelcontext = onContext;
		await plain.client.updateModelContext('created');
		expect(await plain.client.openLink('https://scrt.link/pricing')).toBe(false);
		expect(onContext).not.toHaveBeenCalled();

		const full = await connect({ updateModelContext: { text: {} }, openLinks: {} });
		full.bridge.onupdatemodelcontext = onContext;
		const onLink = vi.fn(async () => ({}));
		full.bridge.onopenlink = onLink;
		await full.client.updateModelContext('created');
		expect(await full.client.openLink('https://scrt.link/pricing')).toBe(true);
		expect(onContext).toHaveBeenCalledWith(
			{ content: [{ type: 'text', text: 'created' }] },
			expect.anything()
		);
		expect(onLink).toHaveBeenCalledWith({ url: 'https://scrt.link/pricing' }, expect.anything());
	});
});

describe('parentWindowPort', () => {
	/** A fake parent window and frame: `receive` delivers a message event to the frame. */
	const frame = () => {
		const parent = { postMessage: vi.fn() };
		let listener: ((event: Partial<MessageEvent>) => void) | undefined;
		const self = {
			addEventListener: (_type: string, fn: (event: Partial<MessageEvent>) => void) =>
				(listener = fn)
		} as unknown as Window;
		const port = parentWindowPort(parent, self);
		const received: unknown[] = [];
		port.listen((message) => received.push(message));
		const receive = (event: Partial<MessageEvent>) => listener?.(event);
		return { parent, port, received, receive };
	};
	const hello = { jsonrpc: '2.0' as const, id: 1, method: 'ui/initialize', params: {} };
	const call = { jsonrpc: '2.0' as const, id: 2, method: 'tools/call', params: {} };

	test('sends only the handshake to any origin, the rest to the host origin', () => {
		const { parent, port, receive } = frame();
		port.hello(hello);
		expect(parent.postMessage).toHaveBeenLastCalledWith(hello, '*');
		expect(() => port.hello(call)).toThrow();
		// Nothing else leaves before the host has answered.
		expect(() => port.send(call)).toThrow();
		expect(parent.postMessage).toHaveBeenCalledTimes(1);

		receive({ source: parent as never, origin: 'https://host.example', data: {} });
		port.send(call);
		expect(parent.postMessage).toHaveBeenLastCalledWith(call, 'https://host.example');

		// A later message can't move the target to another origin.
		receive({ source: parent as never, origin: 'https://other.example', data: {} });
		port.send(call);
		expect(parent.postMessage).toHaveBeenLastCalledWith(call, 'https://host.example');
	});

	test('ignores other windows, and never sends to an opaque host origin', () => {
		const { parent, port, received, receive } = frame();
		receive({ source: {} as never, origin: 'https://evil.example', data: call });
		expect(received).toEqual([]);

		receive({ source: parent as never, origin: 'null', data: call });
		expect(received).toEqual([call]);
		expect(() => port.send(call)).toThrow();
		expect(parent.postMessage).not.toHaveBeenCalled();
	});
});
