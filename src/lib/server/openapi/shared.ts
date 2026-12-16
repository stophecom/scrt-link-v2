// Building blocks shared by the endpoint modules of the OpenAPI spec (server only):
// Zod-to-JSON-Schema conversion, the error object, authentication failures and
// code-sample helpers. Error messages are copied from the handlers and
// #lib/server/api-auth.ts; keep them in step when those change.

import { z } from 'zod';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import {
	AGENT_ACCESS_DISABLED_CODE,
	API_KEY_EXPIRED_CODE,
	INSUFFICIENT_SCOPE_CODE
} from '#lib/server/api-auth.ts';

import type { JsonSchema, Parameter, Response } from './types';

// --- Constants ---

/** The production origin, shown in URLs and samples (not the deployment's own origin). */
export const ORIGIN = 'https://scrt.link';
export const API_BASE_URL = `${ORIGIN}/api/v1`;

/** Every operation authenticates with a bearer API key. */
export const bearerSecurity = [{ bearerAuth: [] }];

/** Placeholder key in samples. Real keys start with `ak_`. */
export const SAMPLE_API_KEY = 'ak_your_api_key';

// --- Schemas ---

/**
 * JSON Schema (draft 2020-12) for a Zod schema. `io: 'input'` describes what a client
 * sends (fields with defaults are optional), `'output'` what the server returns.
 */
export const toJsonSchema = (
	schema: z.ZodType,
	{ io = 'output' }: { io?: 'input' | 'output' } = {}
): JsonSchema => {
	const jsonSchema: JsonSchema = z.toJSONSchema(schema, {
		target: 'draft-2020-12',
		io,
		// Refinements (e.g. the plan's expiry options) can't be expressed; the
		// descriptions say what they check.
		unrepresentable: 'any'
	});
	// The document declares the dialect once (`jsonSchemaDialect`).
	delete jsonSchema.$schema;
	return withoutZodArtifacts(jsonSchema) as JsonSchema;
};

// Zod marks startsWith/endsWith/includes checks with formats of its own, which JSON
// Schema tools reject as unknown; the patterns it emits next to them say the same.
const ZOD_ONLY_FORMATS = new Set(['starts_with', 'ends_with', 'includes']);
// For these standard formats Zod adds a long validation regex that says nothing more.
const STANDARD_FORMATS = new Set(['date', 'date-time', 'uuid']);

/** Whether a keyword is noise Zod adds: see the sets above, and `.int()`'s safe-integer bounds. */
const isZodArtifact = (node: Record<string, unknown>, key: string, value: unknown) =>
	(key === 'format' && ZOD_ONLY_FORMATS.has(value as string)) ||
	(key === 'pattern' && STANDARD_FORMATS.has(node.format as string)) ||
	((key === 'minimum' || key === 'maximum') &&
		Math.abs(value as number) === Number.MAX_SAFE_INTEGER);

const withoutZodArtifacts = (node: unknown): unknown => {
	if (Array.isArray(node)) return node.map(withoutZodArtifacts);
	if (!node || typeof node !== 'object') return node;
	const object = node as Record<string, unknown>;
	return Object.fromEntries(
		Object.entries(object)
			.filter(([key, value]) => !isZodArtifact(object, key, value))
			.map(([key, value]) => [key, withoutZodArtifacts(value)])
	);
};

/**
 * Adds Markdown descriptions to the properties of an object schema converted from a
 * shared Zod schema (whose fields carry none). Throws for a property the schema lacks,
 * so a renamed field fails the spec test instead of leaving a stale description.
 */
export const describeProperties = (
	schema: JsonSchema,
	descriptions: Record<string, string>
): JsonSchema => {
	const properties = schema.properties as Record<string, JsonSchema> | undefined;
	for (const [name, description] of Object.entries(descriptions)) {
		if (!properties?.[name]) throw new Error(`OpenAPI: schema has no property "${name}".`);
		properties[name] = { ...properties[name], description };
	}
	return schema;
};

/** A timestamp as the API returns it: ISO 8601 in UTC. */
export const timestamp = () => z.iso.datetime();

/** The receipt id: 8 alphanumeric characters, shown to the creator, never in the link. */
export const receiptIdSchema = z
	.string()
	.regex(/^[A-Za-z0-9]{8}$/)
	.describe('Receipt id: 8 alphanumeric characters.');

const errorCodes = [INSUFFICIENT_SCOPE_CODE, API_KEY_EXPIRED_CODE, AGENT_ACCESS_DISABLED_CODE];

/** The body of every JSON error response. */
export const errorSchema = z
	.object({
		error: z.string().describe('What went wrong, in English. Meant for people, not for parsing.'),
		code: z
			.enum(errorCodes as [string, ...string[]])
			.optional()
			.describe(
				'Machine-readable reason, set for errors a client may want to handle: `insufficient_scope` (the key lacks the scope), `api_key_expired` (create a new key), `agent_access_disabled` (AI agents are turned off for the account or organization).'
			),
		issues: z
			.object({
				formErrors: z.array(z.string()),
				fieldErrors: z.record(z.string(), z.array(z.string()))
			})
			.optional()
			.describe('Validation errors, per field (400 `Invalid request` only).')
	})
	.describe('Error');

export const ERROR_SCHEMA_REF = { $ref: '#/components/schemas/Error' };

// --- Responses ---

type ErrorExample = z.input<typeof errorSchema>;

/** A JSON error response; `description` is Markdown and should list every cause. */
export const errorResponse = (description: string, example: ErrorExample): Response => ({
	description,
	content: { 'application/json': { schema: ERROR_SCHEMA_REF, example } }
});

const bullet = (lines: string[]) => lines.map((line) => `- ${line}`).join('\n');

type AuthErrorOptions = {
	scope: ApiKeyScope;
	/** `POST /secrets` predates the 401 and answers a missing token with 403. */
	missingTokenStatus?: 401 | 403;
	/** Operations that clean up let agents through even when agent access is off. */
	allowsBlockedAgents?: boolean;
	/** Endpoint-specific 403 causes, appended to the authentication ones. */
	extra403?: string[];
};

/**
 * The 401/403 responses of `authenticateApiKey` (#lib/server/api-auth.ts), checked
 * in this order: token present, key valid, not expired, scope, two-factor rule of the
 * owner's organizations, plan with API access, agent policy.
 */
export const authErrorResponses = ({
	scope,
	missingTokenStatus = 401,
	allowsBlockedAgents = false,
	extra403 = []
}: AuthErrorOptions): Record<string, Response> => {
	const missingToken = '`No API bearer token provided.`: no `Authorization: Bearer …` header.';
	const causes403 = [
		...(missingTokenStatus === 403 ? [missingToken] : []),
		'`Invalid API key.`: unknown or revoked key, or a personal key whose owner deleted their account.',
		`\`This API key has expired.\` (code \`${API_KEY_EXPIRED_CODE}\`): create a new key.`,
		`\`This API key lacks the "${scope}" scope.\` (code \`${INSUFFICIENT_SCOPE_CODE}\`).`,
		"`The owner of this API key must turn on two-factor authentication.`: one of the owner's organizations requires it.",
		"`API access requires a premium plan.`: the key's plan (the organization's, for organization keys) has no API access.",
		...(allowsBlockedAgents
			? []
			: [
					`\`AI agent access is turned off for this account or organization.\` (code \`${AGENT_ACCESS_DISABLED_CODE}\`): only for requests that identify as an agent (\`X-Scrt-Client: mcp/…\`).`
				]),
		...extra403
	];

	return {
		...(missingTokenStatus === 401
			? {
					'401': errorResponse(`Not authenticated.\n\n${bullet([missingToken])}`, {
						error: 'No API bearer token provided.'
					})
				}
			: {}),
		'403': errorResponse(`Not allowed.\n\n${bullet(causes403)}`, {
			error: `This API key lacks the "${scope}" scope.`,
			code: INSUFFICIENT_SCOPE_CODE
		})
	};
};

/** 429 from a per-key rate limit. */
export const rateLimitResponse = (description = 'Too many requests for this API key.'): Response =>
	errorResponse(`${description} Wait for the window to pass and retry.`, {
		error: 'Too many requests.'
	});

// --- Parameters ---

/**
 * Optional headers that identify an AI agent (the scrt.link MCP server sends them).
 * They label audit events and subject the request to the agent policy; they are
 * self-declared, not authentication.
 */
export const agentHeaderParameters: Parameter[] = [
	{
		name: 'X-Scrt-Client',
		in: 'header',
		description:
			'Identifies the client as an AI agent: `mcp/<version>`. Agent requests are labeled in the audit log, refused while agent access is turned off, and may have their own rate limits.',
		required: false,
		schema: { type: 'string', pattern: '^mcp/[0-9A-Za-z.+-]{1,32}$' },
		example: 'mcp/0.1.0'
	},
	{
		name: 'X-Scrt-Agent',
		in: 'header',
		description:
			'The MCP host running the agent (e.g. `claude-code`), shown in the audit log. Reduced to letters, digits, space, `.`, `_` and `-`, at most 40 characters. Ignored without `X-Scrt-Client`.',
		required: false,
		schema: { type: 'string', maxLength: 40 },
		example: 'claude-code'
	}
];

// --- Code samples ---

/** A curl command against the production API. `body` is pretty-printed JSON. */
export const curlSample = (
	method: string,
	path: string,
	{ headers = [], body }: { headers?: string[]; body?: unknown } = {}
) => {
	// Quoted when it has a query string, which the shell would split at `&`.
	const url = path.includes('?') ? `"${API_BASE_URL}${path}"` : `${API_BASE_URL}${path}`;
	const lines = [
		`curl${method === 'GET' ? '' : ` -X ${method}`} ${url}`,
		`  -H "Authorization: Bearer ${SAMPLE_API_KEY}"`,
		...(body === undefined ? [] : ['  -H "Content-Type: application/json"']),
		...headers.map((header) => `  -H "${header}"`),
		...(body === undefined ? [] : [`  -d '${JSON.stringify(body, null, 2)}'`])
	];
	return lines.join(' \\\n');
};
