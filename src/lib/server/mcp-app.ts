// Hosted MCP server with an MCP App (https://modelcontextprotocol.io/extensions/apps) for
// chat clients such as Claude and ChatGPT. Server-only, one instance per HTTP request
// (stateless, see src/routes/api/mcp/+server.ts).
//
// The point of the design: the secret never reaches the model or this server in plain
// text. The model calls `create_secret` with metadata only; the client shows the
// create-secret view in a sandboxed iframe; the person types the secret there, the view
// encrypts it with a key it generates, and stores only the ciphertext through the
// app-only `store_secret` tool. The link (which holds the key) is shown in the view only.
//
// Prototype scope: anonymous secrets with the anonymous plan limits (text, default expiry,
// one view, no password), like the website without an account.

import {
	registerAppResource,
	registerAppTool,
	RESOURCE_MIME_TYPE
} from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import createSecretViewHtml from 'virtual:mcp-app/create-secret';
import { z } from 'zod';

import { SecretType } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';
import type { AuditRequestContext } from '#lib/server/audit.ts';
import { PostgresRateLimiterStore } from '#lib/server/rate-limit-store.ts';
import { saveSecret } from '#lib/server/secrets.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

export const CREATE_SECRET_VIEW_URI = 'ui://scrt-link/create-secret.html';

// Mirrors MCP_VERSION in packages/mcp; independent, since this server ships with the app.
const SERVER_VERSION = '0.1.0';

const SERVER_INSTRUCTIONS =
	'scrt.link creates one-time secret links. Use create_secret when the user wants to send someone a password, key or other secret. ' +
	'It shows a form in the chat where the user types the secret; it is encrypted in their browser and the link is shown only to them. ' +
	'Never ask the user to paste the secret into the chat and never repeat a secret they wrote in the chat into a tool call.';

// Calls arrive from the chat provider's servers, so one address serves many people.
// The bound is generous; it stops a runaway loop, not a determined abuser.
const STORE_RATE_LIMIT: [count: number, windowMs: number] = [300, 60 * 60_000];
const rateLimitStore = new PostgresRateLimiterStore();

// --- Tool results ---

const text = (message: string) => ({ type: 'text' as const, text: message });

const toolError = (message: string) => ({ content: [text(message)], isError: true });

// --- Server ---

export type McpAppContext = {
	/** Origin the links point to, e.g. https://scrt.link. */
	origin: string;
	/** Client address, for the rate limit. */
	clientAddress: string;
	auditContext: AuditRequestContext;
	/** Skips the rate limit (development). */
	skipRateLimit?: boolean;
};

/** Builds the MCP server: `create_secret` (model), `store_secret` (app only) and the view. */
export const createMcpAppServer = (context: McpAppContext) => {
	const server = new McpServer(
		{ name: 'scrt-link', title: 'scrt.link', version: SERVER_VERSION },
		{ instructions: SERVER_INSTRUCTIONS }
	);

	const limits = getUserPlanLimits(null);
	const maxLength = limits[SecretType.TEXT];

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
			structuredContent: {
				origin: context.origin,
				publicNote: publicNote?.trim() || null,
				maxLength,
				expiresIn: defaultExpiresIn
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
				publicNote: z.string().optional()
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
			// App only: hosts hide it from the model and reject model calls to it.
			_meta: { ui: { resourceUri: CREATE_SECRET_VIEW_URI, visibility: ['app'] } }
		},
		async (args) => {
			// Same schema and limits as an anonymous secret on the website: no password,
			// default expiry, one view.
			const parsed = secretFormSchema().safeParse({
				...args,
				expiresIn: defaultExpiresIn,
				viewLimit: 1
			});
			if (!parsed.success) return toolError('The encrypted secret was not valid.');

			if (!context.skipRateLimit) {
				const count = await rateLimitStore.add(
					`mcp-app:store:${context.clientAddress}`,
					STORE_RATE_LIMIT[1]
				);
				if (count > STORE_RATE_LIMIT[0]) return toolError('Too many requests. Try again later.');
			}

			const { receiptId, expiresAt } = await saveSecret({
				secretRequest: parsed.data,
				secretType: SecretType.TEXT,
				audit: {
					organizationId: null,
					actor: { type: 'anonymous' },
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
