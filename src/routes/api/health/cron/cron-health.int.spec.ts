import { afterEach, describe, expect, test, vi } from 'vitest';

import { NIGHTLY_JOB } from '#lib/server/cron-run.ts';
import { db } from '#lib/server/db/index.ts';
import { cronRun } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';

import { GET } from './+server';

const HOUR = 3_600_000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);

type Run = { status: 'running' | 'succeeded' | 'failed'; startedAt: Date; job?: string };
const recordRuns = (...runs: Run[]) =>
	db.insert(cronRun).values(
		runs.map(({ job = NIGHTLY_JOB, status, startedAt }) => ({
			job,
			status,
			startedAt,
			finishedAt: status === 'running' ? null : new Date(startedAt.getTime() + 60_000),
			summary: { secret: 'never public' }
		}))
	);

const cronHealth = async () => {
	const response = (await invoke(GET, {})) as Response;
	return { status: response.status, body: await response.json(), headers: response.headers };
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe('GET /api/health/cron', () => {
	test('answers 200 "ok" after a recent successful run, without its summary', async () => {
		await recordRuns({ status: 'succeeded', startedAt: hoursAgo(5) });

		const { status, body, headers } = await cronHealth();

		expect(status).toBe(200);
		expect(headers.get('cache-control')).toBe('no-store');
		expect(body).toEqual({ status: 'ok', lastSuccessAt: expect.any(String) });
		expect(JSON.stringify(body)).not.toContain('never public');
	});

	test('answers 503 when no run was ever recorded', async () => {
		expect(await cronHealth()).toMatchObject({
			status: 503,
			body: { status: 'down', lastSuccessAt: null }
		});
	});

	test('answers 503 when the last success is older than the limit', async () => {
		await recordRuns({ status: 'succeeded', startedAt: hoursAgo(30) });

		expect(await cronHealth()).toMatchObject({ status: 503, body: { status: 'down' } });
	});

	test('answers 503 at once when the newest run failed, with the previous success', async () => {
		await recordRuns(
			{ status: 'succeeded', startedAt: hoursAgo(25) },
			{ status: 'failed', startedAt: hoursAgo(1) }
		);

		const { status, body } = await cronHealth();

		expect(status).toBe(503);
		expect(body.lastSuccessAt).not.toBeNull();
	});

	test('skips a run still marked running and judges the one before it', async () => {
		await recordRuns(
			{ status: 'succeeded', startedAt: hoursAgo(3) },
			{ status: 'running', startedAt: hoursAgo(1) }
		);

		expect((await cronHealth()).status).toBe(200);
	});

	test('ignores runs of other jobs', async () => {
		await recordRuns({ job: 'other', status: 'succeeded', startedAt: hoursAgo(1) });

		expect((await cronHealth()).status).toBe(503);
	});

	test('answers 503 when the database is down', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(db, 'select').mockImplementation(() => {
			throw new Error('connection refused');
		});

		expect(await cronHealth()).toMatchObject({ status: 503, body: { status: 'down' } });
	});
});
