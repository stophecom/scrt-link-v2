// OpenAPI description of the Secrets resource (server only): creating, listing and
// destroying one-time secrets. Handlers: src/routes/api/v1/secrets/+server.ts and
// src/routes/api/v1/secrets/[id]/+server.ts. The request body schema is the one the
// handler validates with (secretFormSchema).

import { z } from 'zod';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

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
	SAMPLE_API_KEY,
	timestamp,
	toJsonSchema
} from '../shared';
import type { Resource } from '../types';

// --- Examples ---

// Real output of @scrt-link/client for the text "Hello" (master key
// 7qgM7gvpHzebMIeJpdt9mEqDiU2Nlc0oqLHg), so the shapes and lengths are exact.
const exampleCreateBody = {
	secretIdHash: 'b589a255e58444da6496c3ac978d9e01c3b7edcd2a6c39843f438e4142fe3ae4',
	meta: 'data:application/octet-stream;base64,LmdaauR5vNONat73QAR5xAY2SugTxeM9uYqjosDr1aTO+B/QbOlibiSgMijkHQ+qPaGvWzBD1vL4DI0K0TC5ijxFwmbi',
	content:
		'data:application/octet-stream;base64,Rq3TqonEjOrtwMNdSxSj9Gu1SABFvsKAcSfsQEOSHUaKslYgEK0uic5yOqgL4K5xm2DaIw0=',
	publicKey:
		'-----BEGIN PUBLIC KEY-----\nMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAEInxjJAJY9BAtdGsagzfc5hAZXkYXAk8rz2WfsTSaG6dBZKOgs97plmWLbRheIyIIdJVoljYULKK/Rx6/EUw9d0jxUc1V8L8B4B58nSaeRMRKo7qH0fPmPwV41QdHV6ty\n-----END PUBLIC KEY-----',
	expiresIn: 86400000,
	viewLimit: 1
};
// SHA-256 of JSON.stringify(exampleCreateBody).
const exampleChecksum = '53ae4a18420693cd053261dc5a0191b52a36f45c0cbaf37f1ec99a5def3a1422';

// --- Schemas ---

const createSecretBodySchema = describeProperties(
	toJsonSchema(secretFormSchema(), { io: 'input' }),
	{
		secretIdHash:
			'SHA-256 (lowercase hex) of the master key without its first 28 characters. Identifies the secret without revealing the key.',
		publicKey:
			'A fresh ECDSA P-384 public key as PEM (SPKI). Used to verify downloads of file secrets; required for every secret.',
		meta: `Encrypted metadata: \`{"secretType": "text"}\` (plus file details for files), AES-GCM encrypted with the master key. See the [encryption format](${ORIGIN}/docs/encryption).`,
		content: 'The encrypted secret (AES-GCM with the master key). At most 1,000,000 characters.',
		publicNote:
			'Shown in plain text to the recipient before they reveal the secret, and to you in the secret list of the web app. Never put secret information here.',
		password:
			'Optional password the recipient must enter. Encrypt `meta` and `content` with it first (then with the master key); the server stores only a scrypt hash, to limit guessing. Plans without password protection get `403`.',
		expiresIn:
			'Lifetime in milliseconds: 600000 (10 min), 3600000 (1 h), 86400000 (1 day, the default), 604800000 (7 days) or 2592000000 (30 days). Other values than the default must be in your plan.',
		secretType:
			"The kind of secret, for the plan and white-label checks only: the server can't read the real type, which is in the encrypted `meta`. Defaults to `text`; the client module sends it. Only `text`, `redirect` and `neogram` are meaningful through the API.",
		viewLimit:
			'How many times the secret can be viewed before it is destroyed (1 by default; up to 1000 on plans that allow more than one).'
	}
);

const createSecretResponseSchema = z.object({
	receiptId: receiptIdSchema,
	expiresIn: z.number().int().describe('Lifetime in milliseconds, as requested.'),
	expiresAt: timestamp().describe('When the secret expires.'),
	viewLimit: z.number().int().describe('Views before the secret is destroyed.')
});

const secretStatusSchema = z
	.enum(['active', 'viewed', 'destroyed', 'expired'])
	.describe(
		'`active`: can still be viewed. `viewed`: viewed as many times as allowed. `destroyed`: destroyed by you before that. `expired`: past `expiresAt` before being viewed as many times as allowed.'
	);

const secretSummarySchema = z.object({
	receiptId: receiptIdSchema,
	expiresAt: timestamp(),
	retrievedAt: timestamp()
		.nullable()
		.describe('When the secret was viewed for the last allowed time, or destroyed.'),
	status: secretStatusSchema
});

const listSecretsResponseSchema = z.object({
	secrets: z.array(secretSummarySchema).describe('Newest expiry first.')
});

const destroySecretResponseSchema = z.object({
	receiptId: receiptIdSchema,
	status: z.literal('destroyed')
});

// --- Resource ---

const TAG = 'Secrets';

export const secrets: Resource = {
	slug: 'secrets',
	tag: {
		name: TAG,
		description: `A secret is a piece of text that can be viewed a limited number of times (usually once) through its secret link, and is destroyed after that or when it expires.

**Secrets are end-to-end encrypted.** The client generates a random 36-character master key, encrypts the content and metadata with it (AES-GCM, key derived with PBKDF2), and sends only ciphertext. The master key goes in the fragment of the secret link (\`${ORIGIN}/s#<masterKey>\`), which browsers never send to a server, so scrt.link can't read your secrets. The server identifies a secret by a hash of part of the key (\`secretIdHash\`).

Encrypting by hand is error-prone: use the [client module](https://www.npmjs.com/package/@scrt-link/client) (\`@scrt-link/client\`) or the [CLI](https://www.npmjs.com/package/@scrt-link/cli) (\`scrtlink\`), which do it for you and return the secret link. The [encryption format](${ORIGIN}/docs/encryption) is documented for those writing their own client.

Through the API you can create **text-based secrets** (text, redirect, Neogram). File secrets need chunked, signed uploads and are only available in the web app.

### The secret object

The server never returns a secret's content. What it tracks:

| Field | Description |
| --- | --- |
| \`receiptId\` | 8 alphanumeric characters. Identifies the secret to you (list, destroy); not part of the link. |
| \`expiresAt\` | When the secret expires and can no longer be viewed. |
| \`viewLimit\` | Views allowed before it is destroyed. |
| \`retrievedAt\` | When it was viewed for the last allowed time, or destroyed. |
| \`status\` | \`active\`, \`viewed\`, \`destroyed\` or \`expired\`. |

### Lifecycle

1. **Created** (\`active\`) with a lifetime (\`expiresIn\`) and a view limit.
2. **Viewed**: each view counts against the view limit; after the last allowed view it can no longer be opened (\`viewed\`).
3. **Expired** after \`expiresAt\` if not viewed (\`expired\`). You can **destroy** an active secret at any time (\`destroyed\`).
4. Retrieved and expired secrets are deleted from the database after 7 days.

Secrets are bound to the site they were created on: one created for a white-label domain (\`X-Host\`) opens only there, and one created on scrt.link never on a white-label domain.`
	},
	paths: {
		'/secrets': {
			post: {
				operationId: 'createSecret',
				tags: [TAG],
				summary: 'Create a secret',
				description: `Stores an encrypted secret and returns its receipt id. The secret link is not returned: the client builds it from the master key it generated (\`https://<host>/s#<masterKey>\`).

Encrypt \`meta\` and \`content\` client-side before sending; the [client module](https://www.npmjs.com/package/@scrt-link/client) does this and returns the link as \`secretLink\`.

**Integrity check.** Send \`X-Checksum\`: the SHA-256 (lowercase hex) of the exact request body string. A mismatch is refused, so the body must be sent byte for byte as hashed.

**White-label domains.** To create a secret for a white-label domain, set \`X-Host\` to that domain. Personal keys may use domains of their owner or of an organization they belong to. Organization keys work only on their organization's white-label domain, and \`X-Host\` is required for them.

**Plan limits.** Password protection, expiry options other than the default and view limits above 1 need a plan that includes them. A white-label site can also restrict the secret types it accepts.

CORS is open (\`Access-Control-Allow-Origin: *\`), so browsers may call this endpoint directly.`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.SECRETS_WRITE,
				'x-key-types': ['personal', 'organization'],
				'x-rate-limit': [
					{
						limit: 30,
						windowSeconds: 60,
						appliesTo: 'Requests from AI agents (`X-Scrt-Client: mcp/…`), per key.'
					}
				],
				parameters: [
					{
						name: 'X-Checksum',
						in: 'header',
						description: 'SHA-256 (lowercase hex) of the raw request body.',
						required: true,
						schema: { type: 'string', pattern: '^[0-9a-f]{64}$' },
						example: exampleChecksum
					},
					{
						name: 'X-Host',
						in: 'header',
						description:
							'The white-label domain the secret is for (e.g. `secrets.example.com`). Omit it, or send `scrt.link`, for the main site. Required for organization keys.',
						required: false,
						schema: { type: 'string' },
						example: 'secrets.example.com'
					},
					...agentHeaderParameters
				],
				requestBody: {
					required: true,
					content: {
						'application/json': { schema: createSecretBodySchema, example: exampleCreateBody }
					}
				},
				responses: {
					'200': {
						description: 'The secret was stored.',
						content: {
							'application/json': {
								schema: toJsonSchema(createSecretResponseSchema),
								example: {
									receiptId: 'D0waygL3',
									expiresIn: 86400000,
									expiresAt: '2026-12-17T09:30:00.000Z',
									viewLimit: 1
								}
							}
						}
					},
					'400': errorResponse(
						`The request was refused.

- \`Invalid JSON.\`: the body isn't JSON.
- \`Invalid request\`: the body doesn't match the schema; \`issues\` lists the fields.
- \`Checksum mismatch.\`: \`X-Checksum\` is missing or isn't the SHA-256 of the body.
- \`Organization API keys require the X-Host header to be set to the organization's white-label domain.\`
- \`Not allowed to create secret for host <host>\`: unknown domain, or one the key may not use.
- \`Couldn't save secret.\`: for example a \`secretIdHash\` that is already in use.`,
						{
							error: 'Invalid request',
							issues: {
								formErrors: [],
								fieldErrors: { viewLimit: ['Too big: expected number to be <=1000'] }
							}
						}
					),
					...authErrorResponses({
						scope: ApiKeyScope.SECRETS_WRITE,
						missingTokenStatus: 403,
						extra403: [
							"`Your plan doesn't include this <option> option.`: `password`, `expiresIn` or `viewLimit` beyond the plan.",
							'`Secret type not available for this plan or host.`'
						]
					}),
					'429': rateLimitResponse('Too many secrets created by an AI agent with this key.')
				},
				'x-codeSamples': [
					{
						lang: 'javascript',
						label: 'Client module',
						source: `import { scrtLink, SecretType } from '@scrt-link/client';

const client = scrtLink('${SAMPLE_API_KEY}');

// Encrypts locally, then calls this endpoint.
const { secretLink, receiptId, expiresAt } = await client.createSecret('Hello', {
	secretType: SecretType.TEXT, // TEXT, REDIRECT or NEOGRAM
	expiresIn: 86400000, // 1 day, in milliseconds
	viewLimit: 1,
	publicNote: 'Wi-Fi password',
	password: 'optional password',
	host: 'scrt.link' // or your white-label domain
});`
					},
					{
						lang: 'cli',
						label: 'CLI',
						source: `export SCRT_LINK_API_KEY=${SAMPLE_API_KEY}

scrtlink "Hello" --expires 1d --views 1 --note "Wi-Fi password"`
					},
					{
						lang: 'curl',
						label: 'curl',
						source: `# Encrypt first: meta and content below are ciphertext from the client module.
${curlSample('POST', '/secrets', {
	headers: [`X-Checksum: ${exampleChecksum}`],
	body: exampleCreateBody
})}`
					}
				]
			},
			get: {
				operationId: 'listSecrets',
				tags: [TAG],
				summary: 'List secrets',
				description: `Lists the secrets the key's owner created on the main site (not on white-label domains), newest expiry first, with their status.

Metadata only: never content, encrypted metadata or public notes.`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.SECRETS_READ,
				'x-key-types': ['personal'],
				'x-rate-limit': [{ limit: 120, windowSeconds: 60 }],
				parameters: [...agentHeaderParameters],
				responses: {
					'200': {
						description: "The owner's secrets.",
						content: {
							'application/json': {
								schema: toJsonSchema(listSecretsResponseSchema),
								example: {
									secrets: [
										{
											receiptId: 'D0waygL3',
											expiresAt: '2026-12-17T09:30:00.000Z',
											retrievedAt: null,
											status: 'active'
										},
										{
											receiptId: 'q7RZk2Lm',
											expiresAt: '2026-12-15T18:00:00.000Z',
											retrievedAt: '2026-12-14T18:05:12.000Z',
											status: 'viewed'
										}
									]
								}
							}
						}
					},
					'400': errorResponse(
						'`Listing secrets needs a personal API key.`: organization keys have no secret list.',
						{ error: 'Listing secrets needs a personal API key.' }
					),
					...authErrorResponses({ scope: ApiKeyScope.SECRETS_READ }),
					'429': rateLimitResponse()
				},
				'x-codeSamples': [{ lang: 'curl', label: 'curl', source: curlSample('GET', '/secrets') }]
			}
		},
		'/secrets/{id}': {
			delete: {
				operationId: 'destroySecret',
				tags: [TAG],
				summary: 'Destroy a secret',
				description: `Deletes the content of one of your secrets right away, so its link no longer works. The secret then lists as \`destroyed\`.

Works for any secret the key's owner created, on the main site or a white-label domain. Destroying a secret that is already gone succeeds again. AI agents may destroy secrets even while agent access is turned off, to clean up.`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.SECRETS_WRITE,
				'x-key-types': ['personal'],
				parameters: [
					{
						name: 'id',
						in: 'path',
						description: 'The receipt id of the secret.',
						required: true,
						schema: toJsonSchema(receiptIdSchema),
						example: 'D0waygL3'
					},
					...agentHeaderParameters
				],
				responses: {
					'200': {
						description: 'The secret was destroyed.',
						content: {
							'application/json': {
								schema: toJsonSchema(destroySecretResponseSchema),
								example: { receiptId: 'D0waygL3', status: 'destroyed' }
							}
						}
					},
					'400': errorResponse(
						'`Destroying secrets needs a personal API key.`: organization keys own no secrets.',
						{ error: 'Destroying secrets needs a personal API key.' }
					),
					...authErrorResponses({ scope: ApiKeyScope.SECRETS_WRITE, allowsBlockedAgents: true }),
					'404': errorResponse('`Secret not found.`: no secret with this receipt id is yours.', {
						error: 'Secret not found.'
					})
				},
				'x-codeSamples': [
					{ lang: 'curl', label: 'curl', source: curlSample('DELETE', '/secrets/D0waygL3') }
				]
			}
		}
	}
};
