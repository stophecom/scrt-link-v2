// The OpenAPI JSON endpoint (Node, unit project): serves the document with open CORS.

import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';

import { openApiSpec } from '#lib/server/openapi/index.ts';

import { GET, OPTIONS } from './+server';

// Neither handler reads the event.
const event = {} as RequestEvent;

describe('/api/v1/openapi.json', () => {
	it('serves the spec as JSON, readable from any origin', async () => {
		const response = await GET(event);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(await response.json()).toEqual(JSON.parse(JSON.stringify(openApiSpec)));
	});

	it('answers the CORS preflight', async () => {
		const response = await OPTIONS(event);
		expect(response.status).toBe(204);
		expect(response.headers.get('access-control-allow-methods')).toContain('GET');
	});
});
