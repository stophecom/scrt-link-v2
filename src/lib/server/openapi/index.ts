// The OpenAPI 3.1 description of scrt.link's public REST API (server only): the single
// source of truth for the API reference under /docs/api and for /api/v1/openapi.json.
// One module per resource in ./endpoints; openapi.spec.ts checks the document against
// the route handlers under src/routes/api/v1, so an undocumented endpoint fails CI.

import { ApiKeyScope } from '#lib/data/api-keys.ts';

import { events } from './endpoints/events';
import { secretRequests } from './endpoints/secret-requests';
import { secrets } from './endpoints/secrets';
import { API_BASE_URL, errorSchema, ORIGIN, toJsonSchema } from './shared';
import {
	HTTP_METHODS,
	type HttpMethod,
	type OpenApiDocument,
	type Operation,
	type PathItem,
	type Resource,
	type Tag
} from './types';

export type * from './types';

// --- Document ---

/** Resources in display order (navigation and the order of `tags`). */
export const resources: Resource[] = [secrets, secretRequests, events];

const description = `The scrt.link API creates end-to-end encrypted, one-time secrets and secret requests, and gives organizations their activity log.

## Authentication

Every request needs an API key, sent as a bearer token: \`Authorization: Bearer ak_…\`. Create keys under Account → API Keys (personal keys) or in an organization's settings (organization keys). API access needs a plan that includes it.

- **Personal keys** act for you: create, list and destroy your secrets, and use secret requests.
- **Organization keys** use the organization's plan and work only on its white-label domain; owners' keys can also read the activity log.

Each key has **scopes**; grant only what an integration needs:

| Scope | Allows | Keys |
| --- | --- | --- |
| \`${ApiKeyScope.SECRETS_WRITE}\` | Create secrets, destroy your secrets | Personal, organization |
| \`${ApiKeyScope.SECRETS_READ}\` | List your secrets (metadata only) | Personal |
| \`${ApiKeyScope.REQUESTS_WRITE}\` | Create and delete secret requests | Personal |
| \`${ApiKeyScope.REQUESTS_READ}\` | Read secret requests and their encrypted answers | Personal |
| \`${ApiKeyScope.AUDIT_READ}\` | Read the organization's activity log | Organization, created by an owner |

Keys expire after 30, 90 or 365 days, or never. The full key is shown once, when it is created; scrt.link stores only a hash. Keys created before scopes existed have every scope of their kind.

## End-to-end encryption

Secret content is encrypted on the client; the server only ever receives ciphertext and can't decrypt it. Use the [client module](https://www.npmjs.com/package/@scrt-link/client) (\`npm install @scrt-link/client\`) or the [CLI](https://www.npmjs.com/package/@scrt-link/cli), which encrypt for you, rather than calling the endpoints by hand.

## Errors

Errors are JSON with an \`error\` message, and a \`code\` where a client may want to react: \`insufficient_scope\`, \`api_key_expired\`, \`agent_access_disabled\`. Validation errors (\`400\`) also have \`issues\`, per field.

## Rate limits

Some endpoints have per-key limits (listed on each); over the limit they answer \`429\`.

## AI agents

Clients that act for an AI agent (like the scrt.link MCP server) identify themselves with \`X-Scrt-Client: mcp/<version>\`. Their requests are labeled in the activity log and refused while the account or an organization of its owner has agent access turned off.`;

/** The OpenAPI 3.1 document. Paths are relative to the server URL (`/api/v1`). */
export const openApiSpec: OpenApiDocument = {
	openapi: '3.1.0',
	jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
	info: {
		title: 'scrt.link API',
		version: '1.0.0',
		summary: 'End-to-end encrypted, one-time secrets and secret requests.',
		description,
		contact: { name: 'scrt.link', url: `${ORIGIN}/contact` },
		license: { name: 'MIT', identifier: 'MIT' }
	},
	servers: [{ url: API_BASE_URL, description: 'Production' }],
	security: [{ bearerAuth: [] }],
	tags: resources.map(({ tag }) => tag),
	paths: Object.assign({}, ...resources.map(({ paths }) => paths)),
	components: {
		securitySchemes: {
			bearerAuth: {
				type: 'http',
				scheme: 'bearer',
				description: 'An API key (`ak_…`), from Account → API Keys or an organization’s settings.'
			}
		},
		schemas: { Error: toJsonSchema(errorSchema) }
	},
	externalDocs: { description: 'Guides and reference', url: `${ORIGIN}/docs` }
};

// --- Navigation ---

export type OperationEntry = {
	/** Lowercase, as in the document. */
	method: HttpMethod;
	/** Relative to the server URL, e.g. `/secrets/{id}`. */
	path: string;
	operation: Operation;
};

export type TagEntry = {
	tag: Tag;
	/** URL segment for the resource's reference page, e.g. `secret-requests`. */
	slug: string;
	operations: OperationEntry[];
};

/** Every operation of a path item, in the order the methods are declared. */
const operationsOf = (path: string, item: PathItem): OperationEntry[] =>
	(Object.keys(item) as HttpMethod[])
		.filter((method) => HTTP_METHODS.includes(method))
		.map((method) => ({ method, path, operation: item[method]! }));

/** Tags in display order, each with its operations (in declaration order). */
export const getOperationsByTag = (): TagEntry[] =>
	resources.map(({ tag, slug, paths }) => ({
		tag,
		slug,
		operations: Object.entries(paths).flatMap(([path, item]) => operationsOf(path, item))
	}));
