import { afterEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { invoke } from '#test/integration/event.ts';

const s3 = vi.hoisted(() => ({ send: vi.fn(async () => ({})) }));
vi.mock('#lib/s3.ts', () => ({ s3Client: { send: s3.send } }));

const { GET } = await import('./+server');

const health = async () => (await invoke(GET, {})) as Response;

afterEach(() => {
	vi.restoreAllMocks();
	s3.send.mockReset().mockResolvedValue({});
});

describe('GET /api/health', () => {
	test('answers 200 "ok" when the database and storage respond', async () => {
		const response = await health();

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({
			status: 'ok',
			checks: { database: 'ok', storage: 'ok' }
		});
	});

	test('answers 503 when storage is down, without the error message', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		s3.send.mockRejectedValue(new Error('AccessDenied for bucket secret-bucket'));

		const response = await health();
		const body = await response.json();

		expect(response.status).toBe(503);
		expect(body).toEqual({ status: 'down', checks: { database: 'ok', storage: 'down' } });
		expect(JSON.stringify(body)).not.toContain('secret-bucket');
	});

	test('answers 503 when the database is down', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(db, 'execute').mockRejectedValue(new Error('connection refused'));

		const response = await health();

		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({
			status: 'down',
			checks: { database: 'down', storage: 'ok' }
		});
	});
});
