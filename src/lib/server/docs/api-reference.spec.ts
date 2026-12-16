import { describe, expect, it } from 'vitest';

import { docsNav } from '#lib/data/docs-nav.ts';
import { getOperationsByTag } from '#lib/server/openapi/index.ts';

import {
	apiReferenceDocs,
	getApiOverviewPage,
	getApiReferenceDoc,
	getApiTagPage,
	schemaFields,
	typeLabel
} from './api-reference';

describe('docs navigation', () => {
	it('lists every resource and operation of the OpenAPI spec, in order', () => {
		const section = docsNav.find(({ title }) => title === 'API reference');
		const expected = [
			{ title: 'Overview', href: '/docs/api' },
			...getOperationsByTag().map(({ tag, slug, operations }) => ({
				title: tag.name,
				href: `/docs/api/${slug}`,
				items: operations.map(({ method, operation }) => ({
					title: operation.summary,
					href: `/docs/api/${slug}#${operation.operationId}`,
					method: method.toUpperCase()
				}))
			}))
		];
		expect(section?.items).toEqual(expected);
	});
});

describe('typeLabel', () => {
	it('names nullable, enum, array and formatted types', () => {
		expect(typeLabel({ type: 'string' })).toBe('string');
		expect(typeLabel({ type: ['string', 'null'] })).toBe('nullable string');
		expect(typeLabel({ anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] })).toBe(
			'nullable string (date-time)'
		);
		expect(typeLabel({ type: 'string', enum: ['a', 'b'] })).toBe('enum');
		expect(
			typeLabel({
				anyOf: [
					{ type: 'number', const: 1 },
					{ type: 'number', const: 2 }
				]
			})
		).toBe('enum');
		expect(typeLabel({ type: 'array', items: { type: 'object', properties: {} } })).toBe(
			'array of objects'
		);
	});
});

describe('schemaFields', () => {
	it('flattens properties with required flags, defaults, values and limits', () => {
		const [name, kind] = schemaFields({
			type: 'object',
			required: ['name'],
			properties: {
				name: { type: 'string', maxLength: 150, description: 'The **name**.' },
				kind: { type: 'string', enum: ['a', 'b'], default: 'a' }
			}
		});
		expect(name).toMatchObject({ name: 'name', type: 'string', required: true });
		expect(name.descriptionHtml).toBe(
			'<p>The <strong>name</strong>.</p><p>At most 150 characters.</p>'
		);
		expect(kind).toMatchObject({ name: 'kind', type: 'enum', default: 'a' });
		expect(kind.descriptionHtml).toContain('<code>a</code> <code>b</code>');
	});

	it('nests the fields of objects and array items', () => {
		const [list] = schemaFields({
			type: 'object',
			properties: {
				items: {
					type: 'array',
					items: { type: 'object', properties: { id: { type: 'string' } } }
				}
			}
		});
		expect(list.children).toEqual([expect.objectContaining({ name: 'id', type: 'string' })]);
	});
});

describe('reference pages', () => {
	it('builds a page per resource with every operation', () => {
		for (const { slug, operations } of getOperationsByTag()) {
			const page = getApiTagPage(slug)!;
			expect(page.lead).toMatch(/\.$/);
			expect(page.operations.map((operation) => operation.id)).toEqual(
				operations.map(({ operation }) => operation.operationId)
			);
			for (const operation of page.operations) {
				expect(operation.path).toMatch(/^\/api\/v1\//);
				expect(operation.samples[0]?.label).toBe('cURL');
				expect(operation.responseExample?.html).toContain('hljs');
				expect(operation.returns?.status).toMatch(/^2/);
			}
		}
		expect(getApiTagPage('nope')).toBeNull();
	});

	it('lists every resource on the overview', () => {
		const overview = getApiOverviewPage();
		expect(overview.baseUrl).toBe('https://scrt.link/api/v1');
		expect(overview.resources.map(({ slug }) => slug)).toEqual(
			getOperationsByTag().map(({ slug }) => slug)
		);
	});

	it('renders Markdown twins with every operation and its samples', () => {
		const docs = apiReferenceDocs();
		expect(docs.map(({ href }) => href)).toEqual([
			'/docs/api',
			...getOperationsByTag().map(({ slug }) => `/docs/api/${slug}`)
		]);
		const secrets = getApiReferenceDoc('secrets')!;
		expect(secrets.markdown).toContain('## Create a secret\n\n`POST /api/v1/secrets`');
		expect(secrets.markdown).toContain('### Body parameters');
		expect(secrets.markdown).toContain('```bash\ncurl');
		expect(secrets.markdown).not.toMatch(/^### The secret object/m);
		expect(getApiReferenceDoc('overview')?.markdown).toContain('/api/v1/openapi.json');
	});
});
