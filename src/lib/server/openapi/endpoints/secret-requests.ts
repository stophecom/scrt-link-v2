// OpenAPI description of the Secret requests resource (server only): requests whose
// RSA private key the API client keeps, so it alone can decrypt the answer. Handlers:
// src/routes/api/v1/secret-requests/+server.ts and [receiptId]/+server.ts. The request
// body schema is the one the handler validates with (agentSecretRequestSchema).

import { z } from 'zod';

import { SECRET_REQUEST_RETENTION_PERIOD_IN_DAYS } from '#lib/client/constants.ts';
import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { expiresInOptionsExtended } from '#lib/data/secretSettings.ts';
import { agentSecretRequestSchema } from '#lib/validators/apiSchemas.ts';

import {
	agentHeaderParameters,
	authErrorResponses,
	bearerSecurity,
	curlSample,
	describeProperties,
	errorResponse,
	ORIGIN,
	rateLimitResponse,
	receiptIdSchema,
	timestamp,
	toJsonSchema
} from '../shared';
import type { JsonSchema, Parameter, Resource } from '../types';

// --- Examples ---

const examplePublicKey =
	'{"key_ops":["encrypt"],"ext":true,"alg":"RSA-OAEP-256","kty":"RSA","n":"5E2KPHC0fuCOYT_XlmHwFo_uFjBdZ8Bw07NjnBsN2vAFv_IvYKO-w7Pom1QHGjsdgD_6vmYUeu2CZ035eXIE-szweisjNq7PJOR_YRRBrSMCzxrRphyF8xDpa25SXOvvveD408B9hR6yx_MzPyELJpuqD1dNqRfvuFdE52C5y0w3sa5nfpsuYEzkGN5gklxAKpLfgWFIn9QHS8HEtWFO-DGWppGvBmJyXj8ynuZtO6Z9Cena7UHklYjjBGqQqtfEamxpGwPHC2wiiK6NgdJcq0O32b_hJQ80uFK9gVkvwCawOdhV2hnBHdA2bLE7L1dCRn3oEeiKUte9LdoqHs9pnw","e":"AQAB"}';

const exampleCreateBody = {
	requestIdHash: '99e7174f9bf6819a8d0fe4c0cedf952cedec2bddf449c27b379b42ef457adf40',
	publicKey: examplePublicKey,
	encryptedNote: '<base64 IV || AES-GCM ciphertext of the note>',
	expiresIn: 86400000
};

const exampleSummary = {
	receiptId: 'Xk82LmQa',
	status: 'responded',
	createdAt: '2026-12-16T09:00:00.000Z',
	expiresAt: '2026-12-17T09:00:00.000Z',
	respondedAt: '2026-12-16T09:12:44.000Z'
};

// --- Schemas ---

/**
 * The handler checks `expiresIn` against the plan with a refinement, which JSON Schema
 * can't carry: list the options of the plans that include secret requests instead.
 */
function withExpiryOptions(schema: JsonSchema): JsonSchema {
	const properties = schema.properties as Record<string, JsonSchema>;
	properties.expiresIn = { type: 'integer', enum: expiresInOptionsExtended };
	return schema;
}

const createBodySchema = describeProperties(
	withExpiryOptions(
		toJsonSchema(agentSecretRequestSchema(expiresInOptionsExtended), { io: 'input' })
	),
	{
		requestIdHash:
			'SHA-256 (lowercase hex) of the request id: a random string you generate (36 URL-safe characters in the official clients). Must be unique.',
		publicKey:
			'Your RSA-OAEP (2048-bit, SHA-256) public key, as a JWK serialized with `JSON.stringify`. The responder encrypts the answer for it. Keep the private key: nobody else can decrypt the answer.',
		encryptedNote:
			"Optional note shown to the responder, encrypted with a random AES-GCM key that goes in the request link's fragment (base64 IV || ciphertext).",
		expiresIn:
			"How long the request can be answered, in milliseconds: one of your plan's expiry options (600000, 3600000, 86400000, 604800000 or 2592000000)."
	}
);

const requestStatusSchema = z
	.enum(['pending', 'responded', 'viewed', 'expired'])
	.describe(
		'`pending`: waiting for an answer. `responded`: answered, not fetched yet. `viewed`: the answer was fetched. `expired`: not answered in time.'
	);

const requestSummarySchema = z.object({
	receiptId: receiptIdSchema,
	status: requestStatusSchema,
	createdAt: timestamp(),
	expiresAt: timestamp().describe('Until when the request can be answered.'),
	respondedAt: timestamp().nullable().describe('When it was answered, if it was.')
});

const createResponseSchema = z.object({
	receiptId: receiptIdSchema,
	expiresAt: timestamp(),
	expiresIn: z.number().int().describe('As requested, in milliseconds.')
});

const getResponseSchema = requestSummarySchema.extend({
	response: z
		.object({
			wrappedResponseKey: z
				.string()
				.describe(
					'The AES-256-GCM key of the answer, encrypted with your RSA public key (base64).'
				),
			encryptedResponseMeta: z
				.string()
				.nullable()
				.describe('Encrypted metadata of the answer, if any (AES-GCM, base64 IV || ciphertext).'),
			encryptedResponseContent: z
				.string()
				.describe('The answer, AES-GCM encrypted with the wrapped key (base64 IV || ciphertext).')
		})
		.optional()
		.describe('The encrypted answer. Present once the request was answered.')
});

const listResponseSchema = z.object({
	requests: z.array(requestSummarySchema).describe('Newest first.')
});

const deleteResponseSchema = z.object({
	receiptId: receiptIdSchema,
	status: z.literal('deleted')
});

// --- Shared responses ---

const personalKeyError = errorResponse(
	'`Secret requests through the API need a personal API key.`: organization keys have no secret requests.',
	{ error: 'Secret requests through the API need a personal API key.' }
);

const notFound = errorResponse(
	'`Request not found.`: no request with this receipt id that is yours and was created through the API. Requests made in the browser are not reachable here: only your browser can decrypt their answers.',
	{ error: 'Request not found.' }
);

const receiptIdParameter: Parameter = {
	name: 'receiptId',
	in: 'path',
	description: 'The receipt id of the request.',
	required: true,
	schema: toJsonSchema(receiptIdSchema),
	example: 'Xk82LmQa'
};

// --- Resource ---

const TAG = 'Secret requests';

export const secretRequests: Resource = {
	slug: 'secret-requests',
	tag: {
		name: TAG,
		description: `A secret request asks someone to send you a secret: you share a request link, they type the answer in their browser, and it is encrypted for you before it leaves their device.

**Only you can read the answer.** You generate an RSA-OAEP key pair and send the public key; the responder's browser encrypts the answer with a fresh AES-256-GCM key and wraps that key with your public key. The server stores only ciphertext. Keep the private key (in memory, or wherever your integration keeps secrets): without it the answer can't be decrypted, by anyone.

This is the flow the scrt.link [MCP server](/mcp) uses, so AI agents can ask a person for a credential without it passing through the model. Requests made through the API are text-only (no attachments). Requests you make in the web app are separate and not reachable here.

### The request link

Build it yourself from the request id you hashed into \`requestIdHash\`:

\`${ORIGIN}/r/<requestIdHash>#<requestId>\`, or \`#<requestId>.<noteKey>\` with an encrypted note.

The link is not confidential: it can only *encrypt* an answer for you.

### The request object

| Field | Description |
| --- | --- |
| \`receiptId\` | 8 alphanumeric characters. Identifies the request in this API. |
| \`status\` | \`pending\`, \`responded\`, \`viewed\` or \`expired\`. |
| \`createdAt\` | When you created it. |
| \`expiresAt\` | Until when it can be answered. |
| \`respondedAt\` | When it was answered, or \`null\`. |
| \`response\` | The encrypted answer (only from *Retrieve a secret request*, once answered). |

### Lifecycle

1. **Created** (\`pending\`) for a lifetime (\`expiresIn\`).
2. **Answered** (\`responded\`) once, by whoever has the link; or **expired** if nobody answers in time.
3. **Fetched** (\`viewed\`): the first retrieval of the answer marks it viewed; it stays retrievable until deleted.
4. Deleted by you at any time, or automatically ${SECRET_REQUEST_RETENTION_PERIOD_IN_DAYS} days after it was answered or expired.

Secret requests need a personal API key and a plan that includes them.`
	},
	paths: {
		'/secret-requests': {
			post: {
				operationId: 'createSecretRequest',
				tags: [TAG],
				summary: 'Create a secret request',
				description: `Creates a text-only request for a secret, encrypted for the public key you send. Returns its receipt id; build the request link yourself (see the resource description).

Unknown fields are refused (for example a wrapped private key or an attachment flag): this flow never sends your private key to the server.`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.REQUESTS_WRITE,
				'x-key-types': ['personal'],
				'x-rate-limit': [{ limit: 20, windowSeconds: 60 }],
				parameters: [...agentHeaderParameters],
				requestBody: {
					required: true,
					content: { 'application/json': { schema: createBodySchema, example: exampleCreateBody } }
				},
				responses: {
					'201': {
						description: 'The request was created.',
						content: {
							'application/json': {
								schema: toJsonSchema(createResponseSchema),
								example: {
									receiptId: 'Xk82LmQa',
									expiresAt: '2026-12-17T09:00:00.000Z',
									expiresIn: 86400000
								}
							}
						}
					},
					'400': errorResponse(
						`The request was refused.

- \`Secret requests through the API need a personal API key.\`
- \`Invalid JSON.\`
- \`Invalid request\`: the body doesn't match the schema (including unknown fields, or an \`expiresIn\` your plan doesn't offer); \`issues\` lists the fields.`,
						{
							error: 'Invalid request',
							issues: { formErrors: [], fieldErrors: { expiresIn: ['Valid options are: …'] } }
						}
					),
					...authErrorResponses({
						scope: ApiKeyScope.REQUESTS_WRITE,
						extra403: ["`Secret requests require a premium plan.`: the key owner's plan has none."]
					}),
					'409': errorResponse(
						'`A request with this requestIdHash already exists.`: the same request was sent twice. Generate a new request id.',
						{ error: 'A request with this requestIdHash already exists.' }
					),
					'429': rateLimitResponse()
				},
				'x-codeSamples': [
					{
						lang: 'curl',
						label: 'curl',
						source: `# Generate the RSA key pair and request id locally; send only the public key and hash.
${curlSample('POST', '/secret-requests', { body: exampleCreateBody })}`
					}
				]
			},
			get: {
				operationId: 'listSecretRequests',
				tags: [TAG],
				summary: 'List secret requests',
				description:
					"Lists the requests the key's owner created through the API, newest first, with their status. Metadata only: use *Retrieve a secret request* for an answer.",
				security: bearerSecurity,
				'x-scope': ApiKeyScope.REQUESTS_READ,
				'x-key-types': ['personal'],
				'x-rate-limit': [
					{
						limit: 120,
						windowSeconds: 60,
						appliesTo: 'Shared with *Retrieve a secret request*.'
					}
				],
				parameters: [...agentHeaderParameters],
				responses: {
					'200': {
						description: "The owner's API-created requests.",
						content: {
							'application/json': {
								schema: toJsonSchema(listResponseSchema),
								example: {
									requests: [
										exampleSummary,
										{
											receiptId: 'P3nW9vTc',
											status: 'pending',
											createdAt: '2026-12-16T08:00:00.000Z',
											expiresAt: '2026-12-16T09:00:00.000Z',
											respondedAt: null
										}
									]
								}
							}
						}
					},
					'400': personalKeyError,
					...authErrorResponses({
						scope: ApiKeyScope.REQUESTS_READ,
						extra403: ["`Secret requests require a premium plan.`: the key owner's plan has none."]
					}),
					'429': rateLimitResponse()
				},
				'x-codeSamples': [
					{ lang: 'curl', label: 'curl', source: curlSample('GET', '/secret-requests') }
				]
			}
		},
		'/secret-requests/{receiptId}': {
			get: {
				operationId: 'getSecretRequest',
				tags: [TAG],
				summary: 'Retrieve a secret request',
				description: `Returns the request's status and, once it was answered, the encrypted answer.

To decrypt: unwrap \`wrappedResponseKey\` with your RSA private key (RSA-OAEP, SHA-256) to get the AES-256-GCM key, then decrypt \`encryptedResponseContent\` (base64 of a 12-byte IV followed by the ciphertext).

The first retrieval of an answer marks the request \`viewed\` (and, if the key's owner is in an organization, records it in its activity log). Poll no faster than the rate limit allows.`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.REQUESTS_READ,
				'x-key-types': ['personal'],
				'x-rate-limit': [
					{ limit: 120, windowSeconds: 60, appliesTo: 'Shared with *List secret requests*.' }
				],
				parameters: [receiptIdParameter, ...agentHeaderParameters],
				responses: {
					'200': {
						description: 'The request, with the encrypted answer once there is one.',
						content: {
							'application/json': {
								schema: toJsonSchema(getResponseSchema),
								example: {
									...exampleSummary,
									response: {
										wrappedResponseKey: '<base64 RSA-OAEP ciphertext of the AES key>',
										encryptedResponseMeta: null,
										encryptedResponseContent: '<base64 IV || AES-GCM ciphertext>'
									}
								}
							}
						}
					},
					'400': personalKeyError,
					...authErrorResponses({ scope: ApiKeyScope.REQUESTS_READ }),
					'404': notFound,
					'429': rateLimitResponse()
				},
				'x-codeSamples': [
					{ lang: 'curl', label: 'curl', source: curlSample('GET', '/secret-requests/Xk82LmQa') }
				]
			},
			delete: {
				operationId: 'deleteSecretRequest',
				tags: [TAG],
				summary: 'Delete a secret request',
				description:
					'Deletes the request and its answer, if any. The request link stops working. AI agents may delete requests even while agent access is turned off, to clean up.',
				security: bearerSecurity,
				'x-scope': ApiKeyScope.REQUESTS_WRITE,
				'x-key-types': ['personal'],
				parameters: [receiptIdParameter, ...agentHeaderParameters],
				responses: {
					'200': {
						description: 'The request was deleted.',
						content: {
							'application/json': {
								schema: toJsonSchema(deleteResponseSchema),
								example: { receiptId: 'Xk82LmQa', status: 'deleted' }
							}
						}
					},
					'400': personalKeyError,
					...authErrorResponses({ scope: ApiKeyScope.REQUESTS_WRITE, allowsBlockedAgents: true }),
					'404': notFound
				},
				'x-codeSamples': [
					{
						lang: 'curl',
						label: 'curl',
						source: curlSample('DELETE', '/secret-requests/Xk82LmQa')
					}
				]
			}
		}
	}
};
