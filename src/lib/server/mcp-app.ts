// Hosted MCP server with an MCP App (https://modelcontextprotocol.io/extensions/apps) for
// chat clients such as Claude and ChatGPT. Server-only, one instance per HTTP request
// (stateless, see src/routes/api/mcp/+server.ts), for a person signed in through OAuth
// (#lib/server/oauth.ts).
//
// The point of the design: the secret never reaches the model or this server in plain
// text. The model calls `create_secret` with metadata only; the client shows the
// create-secret view in a sandboxed iframe; the person types the secret there, the view
// encrypts it with a key it generates, and stores only the ciphertext through the
// app-only `store_secret` tool. The link (which holds the key) is shown in the view only.
// Secrets belong to the signed-in account and follow its plan's limits.

import {
	registerAppResource,
	registerAppTool,
	RESOURCE_MIME_TYPE
} from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import createSecretViewHtml from 'virtual:mcp-app/create-secret';
import { z } from 'zod';

import { SecretType, type TierOptions } from '#lib/data/enums.ts';
import type { getUserPlanLimits } from '#lib/data/plans.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import { exceededSecretOptionLimit } from '#lib/secret-policy.ts';
import { type AuditRequestContext, resolveAuditOrganizationId } from '#lib/server/audit.ts';
import { PostgresRateLimiterStore } from '#lib/server/rate-limit-store.ts';
import { fetchSecrets, saveSecret } from '#lib/server/secrets.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

export const CREATE_SECRET_VIEW_URI = 'ui://scrt-link/create-secret.html';

// Mirrors MCP_VERSION in packages/mcp; independent, since this server ships with the app.
const SERVER_VERSION = '0.1.0';

const SERVER_INSTRUCTIONS =
	'scrt.link creates one-time secret links. Use create_secret when the user wants to send someone a password, key or other secret. ' +
	'It shows a form in the chat where the user types the secret; it is encrypted in their browser and the link is shown only to them. ' +
	'Never ask the user to paste the secret into the chat and never repeat a secret they wrote in the chat into a tool call.';

// Per account, like the API's agent budget: a model looping on create can't mint links
// without bound. Keyed on the account, since calls arrive from the provider's servers.
const STORE_RATE_LIMIT: [count: number, windowMs: number] = [30, 60_000];
const LIST_LIMIT = 20;
const rateLimitStore = new PostgresRateLimiterStore();

// --- Tool results ---

const text = (message: string) => ({ type: 'text' as const, text: message });

/** Why `store_secret` failed, for the view to explain it; the text is for the model. */
export type StoreSecretErrorCode = 'invalid' | 'plan_option' | 'rate_limited';

const toolError = (message: string, code: StoreSecretErrorCode) => ({
	content: [text(message)],
	structuredContent: { code },
	isError: true
});

// --- Server ---

export type McpAppContext = {
	/** Origin the links point to, e.g. https://scrt.link. */
	origin: string;
	/**
	 * The signed-in account (OAuth access token), its own plan (which decides the
	 * organization its secrets are audited in) and its effective plan's limits.
	 */
	user: {
		id: string;
		email: string;
		subscriptionTier: TierOptions | null;
		planLimits: ReturnType<typeof getUserPlanLimits>;
	};
	auditContext: AuditRequestContext;
	/** Skips the rate limit (development). */
	skipRateLimit?: boolean;
};

/** Builds the MCP server: `create_secret` and `list_secrets` (model), `store_secret` (app only) and the view. */
export const createMcpAppServer = (context: McpAppContext) => {
	const server = new McpServer(
		{ name: 'scrt-link', title: 'scrt.link MCP', version: SERVER_VERSION },
		{ instructions: SERVER_INSTRUCTIONS }
	);

	const { planLimits } = context.user;

	registerAppTool(
		server,
		'create_secret',
		{
			title: 'Create a secret link',
			description:
				'Shows a form in the chat where the user types a secret (password, API key, note) and gets a one-time scrt.link. ' +
				'The secret is encrypted in the user’s browser; you never see it or the link. ' +
				'Only pass a public note if the user wants one: it is shown to the recipient before they open the secret, so it must not contain the secret.',
			inputSchema: z.object({
				publicNote: z
					.string()
					.max(150)
					.optional()
					.describe('Optional, shown to the recipient before opening. No secrets.')
			}),
			annotations: { readOnlyHint: true, openWorldHint: false },
			_meta: { ui: { resourceUri: CREATE_SECRET_VIEW_URI, visibility: ['model', 'app'] } }
		},
		async ({ publicNote }) => ({
			content: [
				text(
					'A form is shown to the user. They type the secret there, it is encrypted in their browser, and the one-time link is shown only to them. ' +
						'You will not see the secret or the link. If no form appears, the user can create the secret at ' +
						`${context.origin}.`
				)
			],
			// What the form offers: the plan's options (passwords, expiration) and length.
			structuredContent: {
				origin: context.origin,
				publicNote: publicNote?.trim() || null,
				maxLength: planLimits[SecretType.TEXT],
				passwordAllowed: planLimits.passwordAllowed,
				expirationOptions: planLimits.expirationOptions,
				defaultExpiresIn
			}
		})
	);

	registerAppTool(
		server,
		'store_secret',
		{
			title: 'Store an encrypted secret',
			description:
				'Used by the create-secret form only. Stores ciphertext produced in the browser.',
			inputSchema: z.object({
				secretIdHash: z.string(),
				meta: z.string(),
				content: z.string(),
				publicKey: z.string(),
				publicNote: z.string().optional(),
				// Like the website and API: the server keeps a hash and asks for the password
				// before releasing the ciphertext, which is also encrypted with it.
				password: z.string().optional(),
				expiresIn: z.number().optional()
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
			// App only: hosts hide it from the model and reject model calls to it.
			_meta: { ui: { resourceUri: CREATE_SECRET_VIEW_URI, visibility: ['app'] } }
		},
		async (args) => {
			// Same schema and plan checks as the API; one view, like every link from the form.
			const parsed = secretFormSchema().safeParse({
				...args,
				expiresIn: args.expiresIn ?? defaultExpiresIn,
				viewLimit: 1
			});
			if (!parsed.success) return toolError('The encrypted secret was not valid.', 'invalid');

			const exceeded = exceededSecretOptionLimit(planLimits, parsed.data);
			if (exceeded)
				return toolError(`Your plan doesn't include this ${exceeded} option.`, 'plan_option');

			if (!context.skipRateLimit) {
				const count = await rateLimitStore.add(
					`mcp-app:store:${context.user.id}`,
					STORE_RATE_LIMIT[1]
				);
				if (count > STORE_RATE_LIMIT[0])
					return toolError('Too many requests. Try again later.', 'rate_limited');
			}

			const { receiptId, expiresAt } = await saveSecret({
				userId: context.user.id,
				secretRequest: parsed.data,
				secretType: SecretType.TEXT,
				audit: {
					// Like the website and the API: an organization whose plan the member uses
					// sees these secrets in its audit log.
					organizationId: await resolveAuditOrganizationId({
						userId: context.user.id,
						personalTier: context.user.subscriptionTier
					}),
					actor: { type: 'user', userId: context.user.id, email: context.user.email },
					context: context.auditContext,
					source: 'mcp'
				}
			});

			const expires = new Date(expiresAt).toISOString();
			return {
				// Never the link: it exists only in the view.
				content: [text(`Secret stored. It expires at ${expires} or after one view.`)],
				structuredContent: { receiptId, expiresAt: expires }
			};
		}
	);

	server.registerTool(
		'list_secrets',
		{
			title: 'List my secret links',
			description:
				'Lists the most recent secret links of the signed-in scrt.link account: the receipt ID, public note, ' +
				'whether the link was opened, and when it expires. Never the secret or the link.',
			inputSchema: z.object({}),
			annotations: { readOnlyHint: true, openWorldHint: false }
		},
		async () => {
			const now = Date.now();
			const secrets = (await fetchSecrets({ userId: context.user.id }))
				.slice(0, LIST_LIMIT)
				.map((row) => ({
					receiptId: row.receiptId,
					publicNote: row.publicNote,
					// Opening keeps the ciphertext until the cleanup job; only deleting wipes it.
					status: row.destroyed
						? 'deleted'
						: row.retrievedAt
							? 'opened'
							: row.expiresAt.getTime() < now
								? 'expired'
								: 'waiting',
					// A deleted secret's retrievedAt is when it was deleted, not opened.
					openedAt: row.destroyed ? null : (row.retrievedAt?.toISOString() ?? null),
					expiresAt: row.expiresAt.toISOString()
				}));
			return {
				content: [text(JSON.stringify(secrets))],
				structuredContent: { secrets }
			};
		}
	);

	registerAppResource(
		server,
		'Create secret form',
		CREATE_SECRET_VIEW_URI,
		{ description: 'Form to type and encrypt a secret in the browser.' },
		async () => ({
			contents: [
				{
					uri: CREATE_SECRET_VIEW_URI,
					mimeType: RESOURCE_MIME_TYPE,
					text: createSecretViewHtml,
					_meta: {
						ui: {
							// The view talks to scrt.link only through the host (tool calls).
							csp: { connectDomains: [], resourceDomains: [] },
							permissions: { clipboardWrite: {} },
							prefersBorder: true
						}
					}
				}
			]
		})
	);

	return server;
};
