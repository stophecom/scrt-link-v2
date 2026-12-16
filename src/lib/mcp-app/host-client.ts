// Minimal MCP Apps client (https://modelcontextprotocol.io/extensions/apps) for the views.
// Runs in the chat client's sandboxed iframe; the host is the parent window.
//
// Speaks only the part of the protocol the views use: the ui/initialize handshake, tool
// results, host context, size changes, and the tools/call, ui/update-model-context and
// ui/open-link requests. The official App class of @modelcontextprotocol/ext-apps does
// the same but bundles zod and the MCP SDK (about 500 KB), which would be most of the
// view. Its protocol types are reused here (type imports only, nothing is bundled).

import type {
	McpUiHostCapabilities,
	McpUiHostContext,
	McpUiToolResultNotification
} from '@modelcontextprotocol/ext-apps';

// --- Wire ---

/** The protocol version ext-apps implements (LATEST_PROTOCOL_VERSION). */
export const PROTOCOL_VERSION = '2026-01-26';

/** How long a request may wait for the host's answer before it fails. */
const REQUEST_TIMEOUT_MS = 60_000;

type JsonRpcMessage = {
	jsonrpc: '2.0';
	id?: string | number;
	method?: string;
	params?: Record<string, unknown>;
	result?: unknown;
	error?: { code: number; message: string };
};

/** A message channel to the host. */
export type HostPort = {
	/** Sends the ui/initialize request, before the host's origin is known. */
	hello: (message: JsonRpcMessage) => void;
	/** Sends any other message, to the host only. Throws if the host can't be addressed. */
	send: (message: JsonRpcMessage) => void;
	listen: (handler: (message: unknown) => void) => void;
};

type MessageSource = Pick<Window, 'addEventListener'>;

/**
 * The parent window as the host. Messages from any other window are ignored.
 *
 * The host's origin isn't known up front (it may be a sandbox proxy on its own origin), so
 * the ui/initialize request, which holds only the view's name and protocol version, goes
 * to '*'. Everything else, tool calls with the ciphertext and password included, goes only
 * to the origin of the host's first message: if the parent frame navigates elsewhere,
 * nothing reaches it. A host on an opaque origin ("null") can't be addressed by origin, so
 * sending to it fails instead of falling back to '*'.
 */
export const parentWindowPort = (
	parent: Pick<Window, 'postMessage'> = window.parent,
	self: MessageSource = window
): HostPort => {
	let hostOrigin: string | undefined;
	return {
		hello: ({ jsonrpc, id, method, params }) => {
			if (method !== 'ui/initialize') throw new Error(`Not a handshake: ${method}`);
			parent.postMessage({ jsonrpc, id, method, params }, '*');
		},
		send: (message) => {
			if (!hostOrigin) throw new Error('The host origin is not known.');
			parent.postMessage(message, hostOrigin);
		},
		listen: (handler) =>
			self.addEventListener('message', (event) => {
				if (event.source !== (parent as unknown)) return;
				if (!hostOrigin && event.origin && event.origin !== 'null') hostOrigin = event.origin;
				handler(event.data);
			})
	};
};

const isMessage = (data: unknown): data is JsonRpcMessage =>
	typeof data === 'object' && data !== null && (data as JsonRpcMessage).jsonrpc === '2.0';

// --- Results ---

export type ToolResult = {
	content?: { type: string; text?: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
};

export type ToolResultParams = McpUiToolResultNotification['params'];

/** A JSON-RPC error answer from the host (e.g. the server refused the request). */
export class HostError extends Error {
	constructor(
		message: string,
		readonly code: number
	) {
		super(message);
	}
}

// --- Client ---

export class HostClient {
	hostContext: McpUiHostContext = {};
	hostCapabilities: McpUiHostCapabilities = {};
	/** The result of the tool call that opened the view. */
	ontoolresult?: (params: ToolResultParams) => void;
	/** The whole host context, after a change was merged in. */
	onhostcontextchanged?: (context: McpUiHostContext) => void;

	#nextId = 1;
	#pending = new Map<
		string | number,
		{ resolve: (value: unknown) => void; reject: (error: Error) => void }
	>();

	constructor(
		private readonly appInfo: { name: string; version: string },
		private readonly port: HostPort = parentWindowPort()
	) {
		port.listen((data) => this.#receive(data));
	}

	/** Performs the handshake, then reports the view's size whenever it changes. */
	async connect({ autoResize = true } = {}) {
		const result = (await this.request(
			'ui/initialize',
			{ appInfo: this.appInfo, appCapabilities: {}, protocolVersion: PROTOCOL_VERSION },
			{ hello: true }
		)) as { hostContext?: McpUiHostContext; hostCapabilities?: McpUiHostCapabilities };
		this.hostContext = result?.hostContext ?? {};
		this.hostCapabilities = result?.hostCapabilities ?? {};
		this.notify('ui/notifications/initialized');
		if (autoResize) this.#observeSize();
	}

	/** Calls a tool of the view's MCP server through the host. */
	callServerTool(name: string, args: Record<string, unknown>) {
		return this.request('tools/call', { name, arguments: args }) as Promise<ToolResult>;
	}

	/** Adds context for the model's next turns. Never put secret material in it. */
	async updateModelContext(text: string) {
		if (!this.hostCapabilities.updateModelContext) return;
		await this.request('ui/update-model-context', { content: [{ type: 'text', text }] });
	}

	/** Asks the host to open `url` in a browser. Returns false if it can't. */
	async openLink(url: string) {
		if (!this.hostCapabilities.openLinks) return false;
		const result = (await this.request('ui/open-link', { url })) as { isError?: boolean };
		return !result?.isError;
	}

	request(method: string, params: Record<string, unknown>, { hello = false } = {}) {
		const id = this.#nextId++;
		const message: JsonRpcMessage = { jsonrpc: '2.0', id, method, params };
		return new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`${method} timed out`));
			}, REQUEST_TIMEOUT_MS);
			const settle = () => (clearTimeout(timer), this.#pending.delete(id));
			this.#pending.set(id, {
				resolve: (value) => (settle(), resolve(value)),
				reject: (error) => (settle(), reject(error))
			});
			try {
				if (hello) this.port.hello(message);
				else this.port.send(message);
			} catch (error) {
				settle();
				reject(error);
			}
		});
	}

	notify(method: string, params?: Record<string, unknown>) {
		this.port.send({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
	}

	#receive(data: unknown) {
		if (!isMessage(data)) return;
		const { id, method, params } = data;

		// An answer to one of our requests.
		if (method === undefined && id !== undefined) {
			const pending = this.#pending.get(id);
			if (!pending) return;
			this.#pending.delete(id);
			if (data.error) pending.reject(new HostError(data.error.message, data.error.code));
			else pending.resolve(data.result);
			return;
		}

		// A request from the host: answer the ones every view must handle, refuse the rest.
		if (method !== undefined && id !== undefined) {
			if (method === 'ping' || method === 'ui/resource-teardown') {
				this.port.send({ jsonrpc: '2.0', id, result: {} });
			} else {
				this.port.send({
					jsonrpc: '2.0',
					id,
					error: { code: -32601, message: `Method not found: ${method}` }
				});
			}
			return;
		}

		if (method === 'ui/notifications/tool-result') {
			this.ontoolresult?.(params as ToolResultParams);
		} else if (method === 'ui/notifications/host-context-changed') {
			this.hostContext = { ...this.hostContext, ...(params as McpUiHostContext) };
			this.onhostcontextchanged?.(this.hostContext);
		}
	}

	// Same measurement as ext-apps: the document's content height, once per frame.
	#observeSize() {
		let scheduled = false;
		let lastWidth = 0;
		let lastHeight = 0;
		const measure = () => {
			if (scheduled) return;
			scheduled = true;
			requestAnimationFrame(() => {
				scheduled = false;
				const root = document.documentElement;
				const previous = root.style.height;
				root.style.height = 'max-content';
				const height = Math.ceil(root.getBoundingClientRect().height);
				root.style.height = previous;
				const width = Math.ceil(window.innerWidth);
				if (width === lastWidth && height === lastHeight) return;
				lastWidth = width;
				lastHeight = height;
				this.notify('ui/notifications/size-changed', { width, height });
			});
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(document.documentElement);
		observer.observe(document.body);
	}
}
