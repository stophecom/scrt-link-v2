// Public check of the nightly cleanup for uptime monitors: runs on the server and
// answers 200 when the last finished run of `/api/v1/cron` succeeded within
// CRON_STALE_HOURS, 503 otherwise.
//
// The job runs once a night behind CRON_SECRET, so an outside monitor can neither run
// nor watch it. This reads its `cron_run` record instead: a plain keyword monitor on
// this path (`"status":"ok"`) then catches a failed, crashed or skipped run, without
// a heartbeat service. Kept apart from /api/health: a failed cleanup is not an outage.
//
// Public, so it returns the status and the time of the last success only, never the
// run's summary or errors.

import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { and, desc, eq, ne } from 'drizzle-orm';

import { CRON_STALE_HOURS } from '#lib/server/admin-monitoring.ts';
import { NIGHTLY_JOB } from '#lib/server/cron-run.ts';
import { db } from '#lib/server/db/index.ts';
import { cronRun } from '#lib/server/db/schema.ts';

const down = (lastSuccessAt: Date | null) =>
	json(
		{ status: 'down', lastSuccessAt: lastSuccessAt?.toISOString() ?? null },
		{ status: 503, headers: { 'cache-control': 'no-store' } }
	);

export const GET: RequestHandler = async () => {
	let latest: { status: string; finishedAt: Date | null } | undefined;
	let lastSuccess: { finishedAt: Date | null } | undefined;
	try {
		// The newest finished run decides, so a failed night shows at once rather than
		// when the previous success goes stale. A run stuck in `running` crashed without
		// recording its end; it is skipped and the staleness limit catches it.
		[[latest], [lastSuccess]] = await Promise.all([
			db
				.select({ status: cronRun.status, finishedAt: cronRun.finishedAt })
				.from(cronRun)
				.where(and(eq(cronRun.job, NIGHTLY_JOB), ne(cronRun.status, 'running')))
				.orderBy(desc(cronRun.startedAt))
				.limit(1),
			db
				.select({ finishedAt: cronRun.finishedAt })
				.from(cronRun)
				.where(and(eq(cronRun.job, NIGHTLY_JOB), eq(cronRun.status, 'succeeded')))
				.orderBy(desc(cronRun.startedAt))
				.limit(1)
		]);
	} catch (error) {
		console.error('Cron health check failed.', error);
		return down(null);
	}

	const lastSuccessAt = lastSuccess?.finishedAt ?? null;
	const fresh =
		latest?.status === 'succeeded' &&
		latest.finishedAt !== null &&
		Date.now() - latest.finishedAt.getTime() < CRON_STALE_HOURS * 3_600_000;

	if (!fresh) return down(lastSuccessAt);
	return json(
		{ status: 'ok', lastSuccessAt: lastSuccessAt?.toISOString() ?? null },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
