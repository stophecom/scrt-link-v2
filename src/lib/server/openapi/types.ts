// Types for the OpenAPI 3.1 document of the public REST API (server only). Covers the
// subset of OpenAPI the spec uses, plus the vendor extensions the /docs reference pages
// read: `x-scope`, `x-key-types`, `x-rate-limit` and `x-codeSamples`.

import type { ApiKeyScope } from '#lib/data/api-keys.ts';

// --- JSON Schema ---

/** A JSON Schema (draft 2020-12, the OpenAPI 3.1 dialect). */
export type JsonSchema = { [keyword: string]: unknown };

// --- Operations ---

export const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Who an API key belongs to: a person (personal key) or an organization. */
export type ApiKeyType = 'personal' | 'organization';

export type CodeSample = {
	/** `curl` for raw HTTP, `javascript` for `@scrt-link/client`, `cli` for `scrtlink`. */
	lang: 'curl' | 'javascript' | 'cli';
	label: string;
	source: string;
};

/** A per-key request budget: at most `limit` requests per `windowSeconds`. */
export type RateLimit = {
	limit: number;
	windowSeconds: number;
	/** Markdown: which keys or requests it applies to, if not all. */
	appliesTo?: string;
};

export type Parameter = {
	name: string;
	in: 'path' | 'query' | 'header';
	description: string;
	required?: boolean;
	schema: JsonSchema;
	example?: unknown;
};

export type MediaType = {
	schema: JsonSchema;
	example?: unknown;
};

export type Header = {
	description: string;
	schema: JsonSchema;
};

export type Response = {
	description: string;
	headers?: Record<string, Header>;
	content?: { 'application/json': MediaType };
};

export type RequestBody = {
	description?: string;
	required: boolean;
	content: { 'application/json': MediaType };
};

export type Operation = {
	/** camelCase, unique across the document. */
	operationId: string;
	/** Exactly one tag: the resource the operation belongs to. */
	tags: [string];
	summary: string;
	/** Markdown. */
	description: string;
	security: Array<Record<string, string[]>>;
	/** The API key scope the operation needs; null if it needs none. */
	'x-scope': ApiKeyScope | null;
	/** The kinds of API key that may call it. */
	'x-key-types': ApiKeyType[];
	'x-rate-limit'?: RateLimit[];
	parameters?: Parameter[];
	requestBody?: RequestBody;
	/** Keyed by status code. */
	responses: Record<string, Response>;
	'x-codeSamples': CodeSample[];
};

export type PathItem = Partial<Record<HttpMethod, Operation>>;

// --- Document ---

export type Tag = {
	name: string;
	/** Markdown: the resource's object, its fields and lifecycle. */
	description: string;
};

/** One resource of the API: its tag and the paths (relative to the server URL) it owns. */
export type Resource = {
	tag: Tag;
	/** URL segment for the docs page, e.g. `secret-requests`. */
	slug: string;
	paths: Record<string, PathItem>;
};

export type OpenApiDocument = {
	openapi: '3.1.0';
	jsonSchemaDialect: string;
	info: {
		title: string;
		version: string;
		summary: string;
		description: string;
		contact: { name: string; url: string };
		license: { name: string; identifier: string };
	};
	servers: Array<{ url: string; description: string }>;
	security: Array<Record<string, string[]>>;
	tags: Tag[];
	paths: Record<string, PathItem>;
	components: {
		securitySchemes: Record<string, { type: 'http'; scheme: 'bearer'; description: string }>;
		schemas: Record<string, JsonSchema>;
	};
	externalDocs: { description: string; url: string };
};
