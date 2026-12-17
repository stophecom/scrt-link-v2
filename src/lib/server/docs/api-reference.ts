// The API reference (/docs/api) built from the OpenAPI spec (server only): page data for
// the overview and the per-resource pages (descriptions rendered from Markdown, fields
// flattened from JSON Schema, code samples highlighted), their Markdown twins
// (/docs/api.md, /docs/api/<tag>.md), and the pages for /llms.txt and /llms-full.txt.
// Everything is derived from #lib/server/openapi, so the reference can't drift from the
// spec; api-reference.spec.ts checks the sidebar entries against it.

import type { HttpMethod as NavMethod } from '#lib/data/docs-nav.ts';
import {
	getOperationsByTag,
	type JsonSchema,
	openApiSpec,
	type OperationEntry,
	type Parameter,
	type RateLimit,
	type TagEntry
} from '#lib/server/openapi/index.ts';

import { escapeHtml, highlightCode } from './highlight.ts';
import type { LlmsDoc } from './llms.ts';
import { renderInlineMarkdown, renderMarkdown } from './markdown.ts';

// --- Constants ---

export const API_BASE_URL = openApiSpec.servers[0].url;
/** The base path shown before each operation's path, e.g. `/api/v1`. */
export const API_BASE_PATH = new URL(API_BASE_URL).pathname;
export const OPENAPI_JSON_PATH = '/api/v1/openapi.json';

export const API_OVERVIEW_TITLE = 'API reference';
export const API_OVERVIEW_DESCRIPTION =
	'Every endpoint of the scrt.link REST API: authentication, parameters, responses and examples.';

// Agent headers are optional and only for agent clients: listed apart, collapsed.
const isAgentHeader = (parameter: Parameter) =>
	parameter.in === 'header' && /^x-scrt-/i.test(parameter.name);

const SAMPLE_ORDER = ['curl', 'javascript', 'cli'] as const;
const SAMPLE_LABELS = { curl: 'cURL', javascript: 'JavaScript', cli: 'CLI' } as const;
const SAMPLE_LANGUAGES = { curl: 'bash', javascript: 'javascript', cli: 'bash' } as const;

// --- Types ---

/** A parameter or a field of a request or response body (ParamTable's DocsField, serializable). */
export type ApiField = {
	name: string;
	/** e.g. `string`, `nullable string (date-time)`, `array of objects`, `enum`. */
	type: string;
	required?: boolean;
	default?: string;
	/** Rendered Markdown, plus allowed values and length or range limits. */
	descriptionHtml?: string;
	children?: ApiField[];
	/** List the children open (the only field of a response, e.g. `secrets`). */
	open?: boolean;
};

export type ApiCodeTab = { label: string; lang: string; code: string; html: string };

export type ApiResponse = {
	status: string;
	/** First line of the description, as HTML. */
	summaryHtml: string;
	/** The rest of the description (the list of causes for errors), as HTML. */
	detailsHtml: string;
};

export type ApiOperation = {
	id: string;
	method: NavMethod;
	/** Full path, e.g. `/api/v1/secrets/{id}`. */
	path: string;
	summary: string;
	descriptionHtml: string;
	scope: string | null;
	keyTypes: string[];
	rateLimitsHtml: string[];
	pathParameters: ApiField[];
	queryParameters: ApiField[];
	headers: ApiField[];
	agentHeaders: ApiField[];
	body: ApiField[];
	/** The success response: its status, description and fields. */
	returns: { status: string; descriptionHtml: string; fields: ApiField[] } | null;
	responses: ApiResponse[];
	samples: ApiCodeTab[];
	responseExample: ApiCodeTab | null;
};

export type ApiTagPage = {
	slug: string;
	title: string;
	/** First sentence of the tag description, as plain text: lead and meta description. */
	lead: string;
	/** The rest of the tag description, as HTML. */
	descriptionHtml: string;
	operations: ApiOperation[];
};

// --- JSON Schema ---

const asSchema = (value: unknown): JsonSchema | undefined =>
	value && typeof value === 'object' ? (value as JsonSchema) : undefined;

const variantsOf = (schema: JsonSchema): JsonSchema[] =>
	((schema.anyOf ?? schema.oneOf) as JsonSchema[] | undefined) ?? [];

const isNull = (schema: JsonSchema) => schema.type === 'null';

/** The schema without its `null` alternative, and whether it had one. */
const unwrapNullable = (schema: JsonSchema): { schema: JsonSchema; nullable: boolean } => {
	if (Array.isArray(schema.type) && schema.type.includes('null')) {
		const types = (schema.type as string[]).filter((type) => type !== 'null');
		return { schema: { ...schema, type: types.length === 1 ? types[0] : types }, nullable: true };
	}
	const variants = variantsOf(schema);
	const nonNull = variants.filter((variant) => !isNull(variant));
	if (variants.length > 1 && nonNull.length === 1) {
		// Keep the outer keywords (description, default), drop the alternatives.
		const rest = Object.fromEntries(
			Object.entries(schema).filter(([key]) => key !== 'anyOf' && key !== 'oneOf')
		);
		return { schema: { ...nonNull[0], ...rest }, nullable: true };
	}
	return { schema, nullable: false };
};

/** Allowed values, from `enum`, `const` or an `anyOf` of consts. */
const allowedValues = (schema: JsonSchema): unknown[] | null => {
	if (Array.isArray(schema.enum)) return schema.enum;
	if ('const' in schema) return [schema.const];
	const variants = variantsOf(schema);
	if (variants.length && variants.every((variant) => 'const' in variant)) {
		return variants.map((variant) => variant.const);
	}
	return null;
};

const baseType = (schema: JsonSchema): string => {
	if (schema.$ref) return String(schema.$ref).split('/').at(-1) ?? 'object';
	if (Array.isArray(schema.type)) return schema.type.join(' | ');
	if (typeof schema.type === 'string') return schema.type;
	const variants = variantsOf(schema);
	if (variants.length) {
		const types = [...new Set(variants.map(baseType))];
		return types.join(' | ');
	}
	if (schema.properties) return 'object';
	return 'any';
};

/** A short type label: `string`, `nullable integer`, `array of objects`, `enum`. */
export const typeLabel = (input: JsonSchema): string => {
	const { schema, nullable } = unwrapNullable(input);
	let label: string;
	const values = allowedValues(schema);
	if (values && values.length > 1) label = 'enum';
	else if (schema.type === 'array') {
		const items = asSchema(schema.items);
		const itemType = items ? typeLabel(items) : 'any';
		label = `array of ${itemType === 'enum' ? 'enums' : `${itemType}s`}`;
	} else {
		label = baseType(schema);
		if (typeof schema.format === 'string') label += ` (${schema.format})`;
	}
	return nullable ? `nullable ${label}` : label;
};

const formatValue = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

const number = (value: number) => value.toLocaleString('en');

/** A min/max pair as a sentence, e.g. "At most 150 characters." */
const rangeText = (min: number | undefined, max: number | undefined, unit: string) => {
	const suffix = unit ? ` ${unit}` : '';
	if (min !== undefined && min === max) return `Exactly ${number(min)}${suffix}.`;
	if (min !== undefined && min > 0 && max !== undefined)
		return `${number(min)} to ${number(max)}${suffix}.`;
	if (max !== undefined) return `At most ${number(max)}${suffix}.`;
	if (min !== undefined && min > 0) return `At least ${number(min)}${suffix}.`;
	return '';
};

/** Length, range and item limits as sentences, e.g. "Exactly 64 characters." */
const constraintsText = (schema: JsonSchema): string => {
	const { minLength, maxLength, minimum, maximum, minItems, maxItems } = schema as Record<
		string,
		number | undefined
	>;
	// Zod's safe-integer bounds say nothing a reader needs.
	const meaningful = (value: number | undefined) =>
		value !== undefined && Math.abs(value) < Number.MAX_SAFE_INTEGER ? value : undefined;
	return [
		rangeText(minLength, maxLength, 'characters'),
		rangeText(meaningful(minimum), meaningful(maximum), ''),
		rangeText(minItems, maxItems, 'items')
	]
		.filter(Boolean)
		.join(' ');
};

/** The limits, unless the description already states them (mentions the upper bound). */
const limitsText = (schema: JsonSchema, description = '') => {
	const text = constraintsText(schema);
	const bound = text
		.match(/\d[\d,]*/g)
		?.at(-1)
		?.replace(/,/g, '');
	if (!bound) return text;
	const mentioned = new RegExp(`(^|[^\\d,])(${bound}|${number(+bound)})(?![\\d,]\\d)`);
	return mentioned.test(description) ? '' : text;
};

/** A field's description as HTML: its Markdown, allowed values and limits. */
const fieldDescriptionHtml = (description: string | undefined, schema: JsonSchema) => {
	const { schema: inner } = unwrapNullable(schema);
	const itemSchema = inner.type === 'array' ? asSchema(inner.items) : undefined;
	const values = allowedValues(inner) ?? (itemSchema ? allowedValues(itemSchema) : null);
	const parts: string[] = [];
	if (description) parts.push(renderMarkdown(description));
	if (values?.length === 1) {
		parts.push(`<p>Always <code>${escapeHtml(formatValue(values[0]))}</code>.</p>`);
	} else if (values) {
		parts.push(
			`<p class="docs-param-values"><span>Possible values:</span> ${values
				.map((value) => `<code>${escapeHtml(formatValue(value))}</code>`)
				.join(' ')}</p>`
		);
	}
	const limits = limitsText(inner, description);
	if (limits) parts.push(`<p>${limits}</p>`);
	return parts.join('') || undefined;
};

/** The fields of an object schema (or of an array's items), with their nested fields. */
export const schemaFields = (input: JsonSchema | undefined): ApiField[] => {
	if (!input) return [];
	const { schema } = unwrapNullable(input);
	if (schema.type === 'array') return schemaFields(asSchema(schema.items));
	const properties = asSchema(schema.properties) as Record<string, JsonSchema> | undefined;
	if (!properties) return [];
	const required = new Set((schema.required as string[] | undefined) ?? []);
	return Object.entries(properties).map(([name, property]) => {
		const children = schemaFields(property);
		return {
			name,
			type: typeLabel(property),
			required: required.has(name) || undefined,
			default: property.default === undefined ? undefined : formatValue(property.default),
			descriptionHtml: fieldDescriptionHtml(property.description as string | undefined, property),
			children: children.length ? children : undefined
		};
	});
};

const parameterField = (parameter: Parameter): ApiField => ({
	name: parameter.name,
	type: typeLabel(parameter.schema),
	required: parameter.required || undefined,
	default:
		parameter.schema.default === undefined ? undefined : formatValue(parameter.schema.default),
	descriptionHtml: fieldDescriptionHtml(parameter.description, parameter.schema)
});

// --- Operations ---

const plural = (count: number, unit: string) => (count === 1 ? unit : `${count} ${unit}s`);

/** e.g. "30 requests per minute", "100 requests per 10 minutes". */
const rateLimitText = ({ limit, windowSeconds: seconds }: RateLimit) => {
	const window =
		seconds % 3600 === 0
			? plural(seconds / 3600, 'hour')
			: seconds % 60 === 0
				? plural(seconds / 60, 'minute')
				: plural(seconds, 'second');
	return `${limit} requests per ${window}`;
};

const isSuccess = (status: string) => /^2/.test(status);

const splitDescription = (description: string) => {
	const [first, ...rest] = description.trim().split(/\n\s*\n/);
	return { first, rest: rest.join('\n\n') };
};

const sortedSamples = (entry: OperationEntry) =>
	[...entry.operation['x-codeSamples']].sort(
		(a, b) => SAMPLE_ORDER.indexOf(a.lang) - SAMPLE_ORDER.indexOf(b.lang)
	);

const successResponse = (entry: OperationEntry) =>
	Object.entries(entry.operation.responses).find(([status]) => isSuccess(status));

const exampleJson = (entry: OperationEntry) => {
	const [status, response] = successResponse(entry) ?? [];
	const example = response?.content?.['application/json']?.example;
	return status && example !== undefined
		? { status, code: JSON.stringify(example, null, 2) }
		: null;
};

const buildOperation = (entry: OperationEntry): ApiOperation => {
	const { operation } = entry;
	const parameters = operation.parameters ?? [];
	const success = successResponse(entry);
	const example = exampleJson(entry);

	return {
		id: operation.operationId,
		method: entry.method.toUpperCase() as NavMethod,
		path: `${API_BASE_PATH}${entry.path}`,
		summary: operation.summary,
		descriptionHtml: renderMarkdown(operation.description),
		scope: operation['x-scope'],
		keyTypes: operation['x-key-types'],
		rateLimitsHtml: (operation['x-rate-limit'] ?? []).map(
			(limit) =>
				`${rateLimitText(limit)}${limit.appliesTo ? `: ${renderInlineMarkdown(limit.appliesTo)}` : '.'}`
		),
		pathParameters: parameters.filter((p) => p.in === 'path').map(parameterField),
		queryParameters: parameters.filter((p) => p.in === 'query').map(parameterField),
		headers: parameters.filter((p) => p.in === 'header' && !isAgentHeader(p)).map(parameterField),
		agentHeaders: parameters.filter(isAgentHeader).map(parameterField),
		body: schemaFields(operation.requestBody?.content['application/json'].schema),
		returns: success
			? {
					status: success[0],
					descriptionHtml: renderMarkdown(success[1].description),
					fields: schemaFields(success[1].content?.['application/json']?.schema).map(
						(field, _, fields) => ({ ...field, open: fields.length === 1 })
					)
				}
			: null,
		responses: Object.entries(operation.responses).map(([status, response]) => {
			const { first, rest } = splitDescription(response.description);
			return {
				status,
				summaryHtml: renderInlineMarkdown(first),
				detailsHtml: rest ? renderMarkdown(rest) : ''
			};
		}),
		samples: sortedSamples(entry).map((sample) => ({
			label: SAMPLE_LABELS[sample.lang],
			lang: SAMPLE_LANGUAGES[sample.lang],
			code: sample.source,
			html: highlightCode(sample.source, SAMPLE_LANGUAGES[sample.lang])
		})),
		responseExample: example
			? {
					label: `Response ${example.status}`,
					lang: 'json',
					code: example.code,
					html: highlightCode(example.code, 'json')
				}
			: null
	};
};

// --- Pages ---

/** Markdown without formatting, for the lead and meta description. */
const plainText = (markdown: string) =>
	markdown
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/[*`]/g, '')
		.replace(/\s+/g, ' ')
		.trim();

/** The first sentence of a description, and the rest. */
const splitLead = (description: string) => {
	const match = /^([\s\S]+?[.!?])(\s+|$)/.exec(description.trim());
	if (!match) return { lead: plainText(description), rest: '' };
	return { lead: plainText(match[1]), rest: description.trim().slice(match[0].length) };
};

/** Every resource with its URL segment, in display order. */
export const apiTags = (): TagEntry[] => getOperationsByTag();

/** The page data of /docs/api/<slug>, or null for an unknown resource. */
export const getApiTagPage = (slug: string): ApiTagPage | null => {
	const entry = apiTags().find((tag) => tag.slug === slug);
	if (!entry) return null;
	const { lead, rest } = splitLead(entry.tag.description);
	return {
		slug: entry.slug,
		title: entry.tag.name,
		lead,
		// The tag's `###` sections sit beside the operations (`<h2>`), under the page title.
		descriptionHtml: renderMarkdown(rest, { headingOffset: -1 }),
		operations: entry.operations.map(buildOperation)
	};
};

export type ApiOverviewPage = {
	title: string;
	description: string;
	baseUrl: string;
	openApiPath: string;
	descriptionHtml: string;
	authSample: ApiCodeTab;
	resources: {
		slug: string;
		title: string;
		lead: string;
		operations: { id: string; method: NavMethod; path: string; summary: string }[];
	}[];
};

const authSampleCode = `curl ${API_BASE_URL}/secrets \\\n  -H "Authorization: Bearer ak_your_api_key"`;

/** The page data of /docs/api. */
export const getApiOverviewPage = (): ApiOverviewPage => ({
	title: API_OVERVIEW_TITLE,
	description: API_OVERVIEW_DESCRIPTION,
	baseUrl: API_BASE_URL,
	openApiPath: OPENAPI_JSON_PATH,
	// The spec's own `##` sections (authentication, encryption, errors, limits, agents).
	descriptionHtml: renderMarkdown(openApiSpec.info.description, { headingIdPrefix: 'api' }),
	authSample: {
		label: 'Authenticated request',
		lang: 'bash',
		code: authSampleCode,
		html: highlightCode(authSampleCode, 'bash')
	},
	resources: apiTags().map((entry) => ({
		slug: entry.slug,
		title: entry.tag.name,
		lead: splitLead(entry.tag.description).lead,
		operations: entry.operations.map((operation) => ({
			id: operation.operation.operationId,
			method: operation.method.toUpperCase() as NavMethod,
			path: `${API_BASE_PATH}${operation.path}`,
			summary: operation.operation.summary
		}))
	}))
});

// --- Markdown ---

const indent = (text: string, spaces: number) =>
	text
		.split('\n')
		.map((line) => (line ? `${' '.repeat(spaces)}${line}` : line))
		.join('\n');

/** A field list as nested Markdown bullets. */
const fieldsMarkdown = (fields: FieldSource[], depth = 0): string =>
	fields
		.map((field) => {
			const meta = [
				field.type,
				field.required ? 'required' : null,
				field.default !== undefined ? `default \`${field.default}\`` : null
			]
				.filter(Boolean)
				.join(', ');
			const details = [field.description?.replace(/\s*\n\s*/g, ' '), field.extra]
				.filter(Boolean)
				.join(' ');
			const line = `- \`${field.name}\` (${meta})${details ? `: ${details}` : ''}`;
			const children = field.children?.length ? `\n${fieldsMarkdown(field.children, 1)}` : '';
			return indent(`${line}${children}`, depth * 2);
		})
		.join('\n');

type FieldSource = {
	name: string;
	type: string;
	required?: boolean;
	default?: string;
	description?: string;
	/** Allowed values and limits, as Markdown. */
	extra?: string;
	children?: FieldSource[];
};

const extraMarkdown = (schema: JsonSchema, description?: string) => {
	const { schema: inner } = unwrapNullable(schema);
	const itemSchema = inner.type === 'array' ? asSchema(inner.items) : undefined;
	const values = allowedValues(inner) ?? (itemSchema ? allowedValues(itemSchema) : null);
	return [
		values?.length === 1
			? `Always \`${formatValue(values[0])}\`.`
			: values
				? `One of: ${values.map((value) => `\`${formatValue(value)}\``).join(', ')}.`
				: '',
		limitsText(inner, description)
	]
		.filter(Boolean)
		.join(' ');
};

const schemaFieldSources = (input: JsonSchema | undefined): FieldSource[] => {
	if (!input) return [];
	const { schema } = unwrapNullable(input);
	if (schema.type === 'array') return schemaFieldSources(asSchema(schema.items));
	const properties = asSchema(schema.properties) as Record<string, JsonSchema> | undefined;
	if (!properties) return [];
	const required = new Set((schema.required as string[] | undefined) ?? []);
	return Object.entries(properties).map(([name, property]) => ({
		name,
		type: typeLabel(property),
		required: required.has(name),
		default: property.default === undefined ? undefined : formatValue(property.default),
		description: property.description as string | undefined,
		extra: extraMarkdown(property, property.description as string | undefined),
		children: schemaFieldSources(property)
	}));
};

const parameterSource = (parameter: Parameter): FieldSource => ({
	name: parameter.name,
	type: typeLabel(parameter.schema),
	required: parameter.required,
	default:
		parameter.schema.default === undefined ? undefined : formatValue(parameter.schema.default),
	description: parameter.description,
	extra: extraMarkdown(parameter.schema, parameter.description)
});

const operationMarkdown = (entry: OperationEntry) => {
	const { operation } = entry;
	const parameters = operation.parameters ?? [];
	const lines: string[] = [
		`## ${operation.summary}`,
		'',
		`\`${entry.method.toUpperCase()} ${API_BASE_PATH}${entry.path}\``,
		'',
		[
			operation['x-scope'] ? `Scope: \`${operation['x-scope']}\`` : 'No scope needed',
			`API keys: ${operation['x-key-types'].join(', ')}`
		].join('. ') + '.',
		'',
		operation.description.trim(),
		''
	];

	for (const limit of operation['x-rate-limit'] ?? []) {
		lines.push(
			`Rate limit: ${rateLimitText(limit)}${limit.appliesTo ? `, ${limit.appliesTo}` : '.'}`,
			''
		);
	}

	const groups: [string, FieldSource[]][] = [
		['Path parameters', parameters.filter((p) => p.in === 'path').map(parameterSource)],
		['Query parameters', parameters.filter((p) => p.in === 'query').map(parameterSource)],
		[
			'Headers',
			parameters.filter((p) => p.in === 'header' && !isAgentHeader(p)).map(parameterSource)
		],
		['Agent headers (optional)', parameters.filter(isAgentHeader).map(parameterSource)],
		[
			'Body parameters',
			schemaFieldSources(operation.requestBody?.content['application/json'].schema)
		]
	];
	for (const [title, fields] of groups) {
		if (fields.length) lines.push(`### ${title}`, '', fieldsMarkdown(fields), '');
	}

	const success = successResponse(entry);
	if (success) {
		const [status, response] = success;
		const fields = schemaFieldSources(response.content?.['application/json']?.schema);
		lines.push(`### Returns`, '', `\`${status}\`: ${response.description.trim()}`, '');
		if (fields.length) lines.push(fieldsMarkdown(fields), '');
	}

	const errors = Object.entries(operation.responses).filter(([status]) => !isSuccess(status));
	if (errors.length) {
		lines.push('### Errors', '');
		for (const [status, response] of errors) {
			const { first, rest } = splitDescription(response.description);
			lines.push(`- \`${status}\`: ${first}${rest ? `\n${indent(rest, 2)}` : ''}`);
		}
		lines.push('');
	}

	for (const sample of sortedSamples(entry)) {
		lines.push(
			`### Example request (${SAMPLE_LABELS[sample.lang]})`,
			'',
			`\`\`\`${SAMPLE_LANGUAGES[sample.lang]}`,
			sample.source,
			'```',
			''
		);
	}
	const example = exampleJson(entry);
	if (example) {
		lines.push(`### Example response (${example.status})`, '', '```json', example.code, '```', '');
	}
	return lines.join('\n');
};

/** /docs/api/<slug> as a docs page in Markdown (body without the title). */
const tagDoc = (entry: TagEntry): LlmsDoc => {
	const { lead, rest } = splitLead(entry.tag.description);
	// The tag description's `###` headings belong under the page title, like the operations.
	const description = rest.replace(/^###\s/gm, '## ');
	return {
		title: entry.tag.name,
		href: `/docs/api/${entry.slug}`,
		description: lead,
		markdown: [description, ...entry.operations.map(operationMarkdown)].join('\n\n').trim()
	};
};

/** /docs/api as a docs page in Markdown (body without the title). */
const overviewDoc = (): LlmsDoc => {
	const resources = apiTags()
		.map(
			(entry) =>
				`- [${entry.tag.name}](/docs/api/${entry.slug}): ${entry.operations
					.map((op) => `\`${op.method.toUpperCase()} ${API_BASE_PATH}${op.path}\``)
					.join(', ')}`
		)
		.join('\n');
	return {
		title: API_OVERVIEW_TITLE,
		href: '/docs/api',
		description: API_OVERVIEW_DESCRIPTION,
		markdown: [
			`Base URL: \`${API_BASE_URL}\`. Requests and responses are JSON.`,
			openApiSpec.info.description.trim(),
			'## Resources',
			resources,
			'## OpenAPI specification',
			`The whole API as an OpenAPI 3.1 document: [${OPENAPI_JSON_PATH}](${OPENAPI_JSON_PATH}). Import it into Postman, Insomnia or a code generator.`,
			'## Guides',
			'- [Authentication](/docs/authentication): API keys and scopes.\n- [Errors](/docs/errors): error format and codes.\n- [Limits](/docs/limits): rate limits and size limits.\n- [End-to-end encryption](/docs/encryption): the encryption format, for writing your own client.'
		].join('\n\n')
	};
};

/** The Markdown twin of /docs/api (`overview`) or /docs/api/<slug>, or null. */
export const getApiReferenceDoc = (slug: 'overview' | string): LlmsDoc | null => {
	if (slug === 'overview') return overviewDoc();
	const entry = apiTags().find((tag) => tag.slug === slug);
	return entry ? tagDoc(entry) : null;
};

/** Every page of the reference, for /llms.txt and /llms-full.txt. */
export const apiReferenceDocs = (): LlmsDoc[] => [overviewDoc(), ...apiTags().map(tagDoc)];
