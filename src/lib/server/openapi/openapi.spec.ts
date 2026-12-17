// Checks the OpenAPI document (./index.ts) against the route handlers (Node, unit
// project): every public endpoint under src/routes/api/v1 is documented and every
// documented operation exists, every operation has the fields the docs pages rely on,
// and every example matches its schema.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ALL_API_KEY_SCOPES, scopesForKeyOwner } from '#lib/data/api-keys.ts';
import { expiresInOptionsExtended } from '#lib/data/secretSettings.ts';
import { agentSecretRequestSchema } from '#lib/validators/apiSchemas.ts';
import { secretFormSchema } from '#lib/validators/formSchemas.ts';

import { getOperationsByTag, openApiSpec } from './index';
import type { JsonSchema, Operation } from './types';

// --- Routes ---

const API_ROOT = join(process.cwd(), 'src/routes/api/v1');

/**
 * Endpoints that are deliberately not in the spec: the web app's own endpoints
 * (session-authenticated or anonymous), webhooks and jobs. Keyed `METHOD /path`.
 */
const INTERNAL_ENDPOINTS: Record<string, string> = {
	'GET /client-module': 'Serves the client module as a JS file; documented as a guide.',
	'GET /cron': 'Nightly maintenance job, called by the scheduler with a secret.',
	'GET /domain-status/{name}':
		"DNS status of a white-label domain, for the signed-in owner's settings.",
	'POST /files': 'Presigned upload of public images (white-label logos), for signed-in users.',
	'GET /openapi.json': 'Serves this document.',
	'GET /plans': "The pricing page's plan catalog; no API key.",
	'POST /plans/checkout': 'Stripe checkout for signed-in users.',
	'PUT /plans/checkout': 'Plan changes for signed-in users.',
	'POST /secret-requests/files/{key}':
		'Signed download URL of an encrypted answer attachment (web app).',
	'POST /secrets/{id}': 'Anonymous pre-reveal check of the web app (password, views left).',
	'POST /secrets/files':
		'Presigned upload of encrypted file chunks (web app; files are not in the API).',
	'POST /secrets/files/{key}': 'Signed download URL of an encrypted file chunk (web app reveal).',
	'POST /webhooks': 'Stripe webhook.',
	'POST /webhooks/brevo': 'Brevo marketing webhook.'
};

// CORS preflights and HEAD aren't API operations.
const IGNORED_METHODS = new Set(['OPTIONS', 'HEAD']);

const METHOD_EXPORT =
	/export\s+(?:const|(?:async\s+)?function)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b/g;

const findServerFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return findServerFiles(path);
		return entry.name === '+server.ts' ? [path] : [];
	});

/** `secrets/[id]/+server.ts` → `/secrets/{id}`; route groups `(name)` are dropped. */
const toApiPath = (file: string) => {
	const segments = relative(API_ROOT, file).split(sep).slice(0, -1);
	return `/${segments
		.filter((segment) => !/^\(.+\)$/.test(segment))
		.map((segment) => {
			if (segment.startsWith('[...') || segment.startsWith('[[')) {
				throw new Error(`Unsupported route segment ${segment} in ${file}`);
			}
			return segment.replace(/^\[(\w+)\]$/, '{$1}');
		})
		.join('/')}`;
};

const routeEndpoints = findServerFiles(API_ROOT).flatMap((file) => {
	const methods = [...readFileSync(file, 'utf8').matchAll(METHOD_EXPORT)].map((match) => match[1]);
	if (!methods.length) throw new Error(`No HTTP method export found in ${file}`);
	return methods
		.filter((method) => !IGNORED_METHODS.has(method))
		.map((method) => `${method} ${toApiPath(file)}`);
});

const specEndpoints = Object.entries(openApiSpec.paths).flatMap(([path, item]) =>
	Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`)
);

const operations = getOperationsByTag().flatMap(({ operations }) => operations);

// --- Minimal JSON Schema check ---

/**
 * Validates `value` against the subset of JSON Schema that z.toJSONSchema and the
 * hand-written parameter schemas use. Returns the first mismatch, or null.
 */
const schemaError = (schema: JsonSchema, value: unknown, at = '$'): string | null => {
	const typeOf = (v: unknown) =>
		v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;

	if (schema.anyOf || schema.oneOf) {
		const options = (schema.anyOf ?? schema.oneOf) as JsonSchema[];
		return options.some((option) => !schemaError(option, value, at))
			? null
			: `${at}: matches no option`;
	}
	if ('const' in schema && schema.const !== value) return `${at}: expected ${schema.const}`;
	if (schema.enum && !(schema.enum as unknown[]).includes(value)) return `${at}: not in enum`;
	if (schema.type) {
		const types = [schema.type].flat() as string[];
		const actual = typeOf(value);
		if (!types.includes(actual) && !(actual === 'integer' && types.includes('number'))) {
			return `${at}: expected ${types.join('|')}, got ${actual}`;
		}
	}
	if (typeof value === 'string') {
		if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
			return `${at}: shorter than ${schema.minLength}`;
		}
		if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
			return `${at}: longer than ${schema.maxLength}`;
		}
		if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) {
			return `${at}: doesn't match ${schema.pattern}`;
		}
	}
	if (typeof value === 'number') {
		if (typeof schema.minimum === 'number' && value < schema.minimum) return `${at}: too small`;
		if (typeof schema.maximum === 'number' && value > schema.maximum) return `${at}: too big`;
	}
	if (Array.isArray(value) && schema.items) {
		for (const [i, item] of value.entries()) {
			const error = schemaError(schema.items as JsonSchema, item, `${at}[${i}]`);
			if (error) return error;
		}
	}
	if (typeOf(value) === 'object') {
		const object = value as Record<string, unknown>;
		const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
		for (const name of (schema.required ?? []) as string[]) {
			if (!(name in object)) return `${at}.${name}: missing`;
		}
		for (const [name, item] of Object.entries(object)) {
			if (properties[name]) {
				const error = schemaError(properties[name], item, `${at}.${name}`);
				if (error) return error;
			} else if (schema.additionalProperties === false) {
				return `${at}.${name}: not allowed`;
			}
		}
	}
	return null;
};

const resolveRef = (ref: string): unknown =>
	ref
		.replace(/^#\//, '')
		.split('/')
		.reduce<unknown>(
			(node, key) => (node as Record<string, unknown> | undefined)?.[key],
			openApiSpec
		);

const withRefsResolved = (schema: JsonSchema): JsonSchema =>
	typeof schema.$ref === 'string' ? (resolveRef(schema.$ref) as JsonSchema) : schema;

const collectRefs = (node: unknown): string[] => {
	if (!node || typeof node !== 'object') return [];
	return Object.entries(node).flatMap(([key, value]) =>
		key === '$ref' && typeof value === 'string' ? [value] : collectRefs(value)
	);
};

// --- Tests ---

describe('OpenAPI spec and routes', () => {
	it('documents every public endpoint', () => {
		const undocumented = routeEndpoints.filter(
			(endpoint) => !INTERNAL_ENDPOINTS[endpoint] && !specEndpoints.includes(endpoint)
		);
		expect(undocumented, 'Add these to the spec, or to INTERNAL_ENDPOINTS with a reason').toEqual(
			[]
		);
	});

	it('documents only endpoints that exist', () => {
		expect(specEndpoints.filter((endpoint) => !routeEndpoints.includes(endpoint))).toEqual([]);
	});

	it('excludes only endpoints that exist and are not documented', () => {
		for (const endpoint of Object.keys(INTERNAL_ENDPOINTS)) {
			expect(routeEndpoints, `stale exclusion ${endpoint}`).toContain(endpoint);
			expect(specEndpoints, `${endpoint} is both excluded and documented`).not.toContain(endpoint);
		}
	});
});

describe('OpenAPI document', () => {
	it('is an OpenAPI 3.1 document with a bearer scheme', () => {
		expect(openApiSpec.openapi).toBe('3.1.0');
		expect(openApiSpec.info.title).toBeTruthy();
		expect(openApiSpec.info.version).toBeTruthy();
		expect(openApiSpec.servers[0].url).toMatch(/^https:\/\/.+\/api\/v1$/);
		expect(openApiSpec.components.securitySchemes.bearerAuth).toMatchObject({
			type: 'http',
			scheme: 'bearer'
		});
	});

	it('survives a JSON round trip', () => {
		expect(JSON.parse(JSON.stringify(openApiSpec))).toEqual(openApiSpec);
	});

	it('resolves every $ref', () => {
		for (const ref of collectRefs(openApiSpec)) {
			expect(ref).toMatch(/^#\//);
			expect(resolveRef(ref), ref).toBeTruthy();
		}
	});

	it('has unique tags, each described and used', () => {
		const names = openApiSpec.tags.map((tag) => tag.name);
		expect(new Set(names).size).toBe(names.length);
		for (const { tag, slug, operations } of getOperationsByTag()) {
			expect(tag.description.length, tag.name).toBeGreaterThan(100);
			expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
			expect(operations.length, tag.name).toBeGreaterThan(0);
		}
	});

	it('has unique camelCase operation ids', () => {
		const ids = operations.map(({ operation }) => operation.operationId);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) expect(id).toMatch(/^[a-z][a-zA-Z0-9]*$/);
	});
});

describe.each(operations.map((entry) => [entry.operation.operationId, entry] as const))(
	'operation %s',
	(_, { path, operation }) => {
		const op: Operation = operation;

		it('has the contract fields', () => {
			expect(op.tags).toHaveLength(1);
			expect(openApiSpec.tags.map((tag) => tag.name)).toContain(op.tags[0]);
			expect(op.summary).toBeTruthy();
			expect(op.description.length).toBeGreaterThan(20);
			expect(op.security).toEqual([{ bearerAuth: [] }]);
			expect(op['x-key-types'].length).toBeGreaterThan(0);
			for (const kind of op['x-key-types']) expect(['personal', 'organization']).toContain(kind);
		});

		it('names a scope every allowed key type can hold', () => {
			const scope = op['x-scope'];
			if (scope === null) return;
			expect(ALL_API_KEY_SCOPES).toContain(scope);
			for (const kind of op['x-key-types']) {
				expect(scopesForKeyOwner(kind === 'organization'), kind).toContain(scope);
			}
		});

		it('has code samples, including curl', () => {
			const samples = op['x-codeSamples'];
			expect(samples.map((sample) => sample.lang)).toContain('curl');
			for (const sample of samples) {
				expect(['curl', 'javascript', 'cli']).toContain(sample.lang);
				expect(sample.label).toBeTruthy();
				expect(sample.source).toBeTruthy();
			}
		});

		it('declares exactly its path parameters', () => {
			const inPath = [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
			const declared = (op.parameters ?? [])
				.filter((parameter) => parameter.in === 'path')
				.map((parameter) => {
					expect(parameter.required, parameter.name).toBe(true);
					return parameter.name;
				})
				.sort();
			expect(declared).toEqual(inPath);
		});

		it('has a success response and an example for every JSON body', () => {
			const statuses = Object.keys(op.responses);
			for (const status of statuses) expect(status).toMatch(/^[1-5]\d\d$/);
			expect(statuses.some((status) => status.startsWith('2'))).toBe(true);
			for (const [status, response] of Object.entries(op.responses)) {
				expect(response.description, status).toBeTruthy();
				const media = response.content?.['application/json'];
				if (media) expect(media.example, status).toBeDefined();
			}
			if (op.requestBody) {
				expect(op.requestBody.content['application/json'].example).toBeDefined();
			}
		});

		it('has examples that match their schemas', () => {
			const media = [
				...(op.requestBody
					? [['request', op.requestBody.content['application/json']] as const]
					: []),
				...Object.entries(op.responses).flatMap(([status, response]) =>
					response.content ? [[status, response.content['application/json']] as const] : []
				)
			];
			for (const [label, { schema, example }] of media) {
				expect(schemaError(withRefsResolved(schema), example), label).toBeNull();
			}
			for (const parameter of op.parameters ?? []) {
				if (parameter.example === undefined) continue;
				expect(schemaError(parameter.schema, parameter.example), parameter.name).toBeNull();
			}
		});
	}
);

describe('request examples', () => {
	// The JSON Schema can't express refinements; the handlers' Zod schemas can.
	it('pass the handlers’ own validation', () => {
		const createSecret = openApiSpec.paths['/secrets'].post!;
		expect(
			secretFormSchema().safeParse(createSecret.requestBody!.content['application/json'].example)
				.success
		).toBe(true);

		const createRequest = openApiSpec.paths['/secret-requests'].post!;
		expect(
			agentSecretRequestSchema(expiresInOptionsExtended).safeParse(
				createRequest.requestBody!.content['application/json'].example
			).success
		).toBe(true);
	});
});
