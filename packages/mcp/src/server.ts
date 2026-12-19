// Registers the scrt.link tools on an MCP server (MCP TypeScript SDK v2, both protocol
// eras). Schemas validate every argument; results carry only metadata (see tools.ts and
// guard.ts); share_secret asks the user through a form-mode elicitation, which only
// asks yes/no and never carries the secret.

import {
	acceptedContent,
	CLIENT_CAPABILITIES_META_KEY,
	CLIENT_INFO_META_KEY,
	inputRequired,
	McpServer
} from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { MCP_VERSION } from './api';
import { PathError } from './fs-safe';
import { LeakError } from './guard';
import {
	cancelRequest,
	deleteSecret,
	EXPIRY,
	listSecrets,
	MAX_WAIT_SECONDS,
	receiveSecret,
	requestSecret,
	shareSecret,
	type ToolDeps,
	ToolError,
	type ToolOutcome
} from './tools';

// --- Schemas ---

const relativePath = z
	.string()
	.min(1)
	.max(512)
	.describe(
		'Path relative to the project root: a .env file, a key/certificate file (.pem, .key, …) or a file in a secrets/ folder. Must be git-ignored.'
	);

const destination = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('env'),
		path: relativePath,
		key: z
			.string()
			.regex(/^[A-Z_][A-Z0-9_]{0,127}$/)
			.describe('Environment variable name, e.g. "STRIPE_SECRET_KEY".')
	}),
	z.object({
		type: z.literal('file'),
		path: relativePath,
		overwrite: z.boolean().optional().describe('Replace the file if it exists. Default false.')
	})
]);

const source = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('env'),
		path: relativePath,
		key: z.string().regex(/^[A-Z_][A-Z0-9_]*$/)
	}),
	z.object({ type: z.literal('file'), path: relativePath }),
	z.object({
		type: z.literal('generate'),
		length: z.number().int().min(12).max(128).optional().describe('Default 32.'),
		saveTo: destination.optional().describe('Also store the generated value locally.')
	})
]);

const expiry = z.enum(Object.keys(EXPIRY) as [keyof typeof EXPIRY, ...(keyof typeof EXPIRY)[]]);
const receiptId = z.string().regex(/^[A-Za-z0-9]{4,32}$/);

const SHARED_RULES =
	'Never ask the user to paste a secret into the chat, and never put a secret value in a tool argument.';

// --- Results ---

const toResult = (data: Record<string, unknown>) => ({
	content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
	structuredContent: data
});

const toError = (message: string) => ({
	content: [{ type: 'text' as const, text: message }],
	isError: true
});

/** Runs a tool and turns expected failures into tool errors with safe messages. */
const run = async (handler: () => Promise<ToolOutcome>) => {
	try {
		const outcome = await handler();
		if (outcome.kind === 'confirm') throw new Error('Unexpected confirmation request.');
		return toResult(outcome.data);
	} catch (e) {
		if (e instanceof ToolError || e instanceof PathError || e instanceof LeakError) {
			return toError(e.message);
		}
		// Unknown errors may quote inputs or responses: report them without detail.
		console.error('[scrt-link-mcp] tool failed:', e instanceof Error ? e.name : 'error');
		return toError('The operation failed. Check the scrt.link MCP server logs.');
	}
};

// --- Server ---

type ServerOptions = Omit<ToolDeps, 'api'> & {
	createApi: (agentName: () => string | undefined) => ToolDeps['api'];
	/** Refuse to share when the client can't ask the user for confirmation (default on). */
	requireConfirmation: boolean;
	/**
	 * Why the server can't run tools (e.g. no API key). Tools are still listed, so that
	 * directories can read them from an unconfigured server; every call returns this error.
	 */
	configError?: string;
};

export const createServer = ({
	createApi,
	requireConfirmation,
	configError,
	...rest
}: ServerOptions) => {
	const server = new McpServer(
		{ name: 'scrt-link', version: MCP_VERSION },
		{
			instructions:
				'scrt.link moves secrets between people and this project without the values entering the conversation. ' +
				'Use request_secret when you need a credential from the user or a colleague, share_secret to hand one over. ' +
				// Users often don't know where the secret ends up; the agent is the one place to say so.
				'The first time you use these tools in a conversation, explain to the user in one or two plain sentences how it works: ' +
				'a person enters the secret on a scrt.link page in their browser, it is end-to-end encrypted to this machine and saved to a git-ignored file in the project ' +
				'(usually a .env entry the code reads at runtime), and you never see the value. When sharing, say that the one-time link goes to their clipboard. ' +
				SHARED_RULES
		}
	);

	let clientName: string | undefined;
	const deps: ToolDeps = { ...rest, api: createApi(() => clientName) };

	type Ctx = Parameters<Parameters<typeof server.registerTool>[2]>[1];
	// The SDK types the per-request envelope as an empty object; read it as a record.
	const envelope = (ctx: Ctx) => (ctx.mcpReq.envelope ?? {}) as Record<string, unknown>;
	const remember = (ctx: Ctx) => {
		const info = envelope(ctx)[CLIENT_INFO_META_KEY] as { name?: string } | undefined;
		clientName = info?.name ?? server.server.getClientVersion()?.name ?? clientName;
	};
	const notConfigured = () =>
		configError &&
		toError(`The scrt.link MCP server is not configured: ${configError} See https://scrt.link/mcp`);
	const canElicit = (ctx: Ctx) => {
		const caps = (envelope(ctx)[CLIENT_CAPABILITIES_META_KEY] ??
			server.server.getClientCapabilities()) as { elicitation?: unknown } | undefined;
		return Boolean(caps?.elicitation);
	};

	server.registerTool(
		'request_secret',
		{
			title: 'Request a secret from a person',
			description:
				'Creates a one-time scrt.link request link for a person to enter a secret (API key, password, token) in their browser. ' +
				'The answer is end-to-end encrypted to this machine and later written to a git-ignored .env entry or file by receive_secret; ' +
				`you never see the value. Give the returned requestLink to the person. ${SHARED_RULES}`,
			inputSchema: z.object({
				note: z
					.string()
					.max(1000)
					.optional()
					.describe('Shown to the person: what you need and why. No secrets.'),
				saveTo: destination,
				expiresIn: expiry.optional().describe('How long the link stays open. Default 1h.')
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
		},
		async (args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			return run(() => requestSecret(deps, args));
		}
	);

	server.registerTool(
		'receive_secret',
		{
			title: 'Receive a requested secret',
			description:
				'Checks a request made with request_secret. When answered, decrypts the value locally and writes it to the destination chosen at request time. ' +
				'Returns only the status, never the value. Use waitSeconds to wait for the person.',
			inputSchema: z.object({
				receiptId,
				waitSeconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional()
			}),
			annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
		},
		async (args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			return run(() => receiveSecret(deps, args));
		}
	);

	server.registerTool(
		'share_secret',
		{
			title: 'Share a secret as a one-time link',
			description:
				'Encrypts a value from a .env entry or a file in this project (or a newly generated password) into a one-time scrt.link. ' +
				'The user confirms first; the link goes to their clipboard and is never returned to you. ' +
				`It can be opened once. ${SHARED_RULES}`,
			inputSchema: z.object({
				source,
				expiresIn: expiry.optional().describe('Default 1d.'),
				publicNote: z
					.string()
					.max(150)
					.optional()
					.describe('Shown to the recipient before they open it. No secrets.')
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
		},
		async (args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			const confirmSchema = z.object({ share: z.boolean() });
			const answer = acceptedContent(ctx.mcpReq.inputResponses, 'confirm', confirmSchema);
			const responded = ctx.mcpReq.inputResponses?.confirm !== undefined;

			try {
				const outcome = await shareSecret(deps, args, {
					supported: canElicit(ctx),
					// A declined or cancelled form counts as "no".
					answer: answer ? answer.share : responded ? false : undefined,
					required: requireConfirmation
				});
				if (outcome.kind === 'confirm') {
					return inputRequired({
						inputRequests: {
							confirm: inputRequired.elicit({
								message: outcome.message,
								requestedSchema: confirmSchema
							})
						}
					});
				}
				return run(async () => outcome);
			} catch (e) {
				return run(() => Promise.reject(e));
			}
		}
	);

	server.registerTool(
		'list_secrets',
		{
			title: 'List secrets and requests',
			description:
				'Lists your scrt.link secrets and agent requests with status (active, viewed, expired, pending, responded). Metadata only.',
			inputSchema: z.object({}),
			annotations: { readOnlyHint: true, openWorldHint: true }
		},
		async (_args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			return run(() => listSecrets(deps));
		}
	);

	server.registerTool(
		'delete_secret',
		{
			title: 'Destroy a secret link',
			description: 'Destroys a secret by receipt id so its link stops working.',
			inputSchema: z.object({ receiptId }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: true
			}
		},
		async (args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			return run(() => deleteSecret(deps, args));
		}
	);

	server.registerTool(
		'cancel_secret_request',
		{
			title: 'Cancel a secret request',
			description: 'Deletes a request (and any answer not yet received) by receipt id.',
			inputSchema: z.object({ receiptId }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: true
			}
		},
		async (args, ctx) => {
			remember(ctx);
			const refused = notConfigured();
			if (refused) return refused;
			return run(() => cancelRequest(deps, args));
		}
	);

	return server;
};
