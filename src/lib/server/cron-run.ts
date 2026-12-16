// Records each run of a scheduled job in `cron_run`, for admin Monitoring. Server only.
//
// Recording is best effort: a database hiccup here must not stop the cleanup the job
// exists for, so failures are logged and the job carries on without a record.

import { eq, sql } from 'drizzle-orm';

import { db } from './db';
import { cronRun } from './db/schema';

/** The job name of the nightly cleanup (`/api/v1/cron`). */
export const NIGHTLY_JOB = 'nightly';

/** Runs kept per job. One a night is about three months. */
const RUNS_KEPT = 90;

/** Starts a run record. Returns its id, or null when it could not be written. */
export const startCronRun = async (job: string) => {
	try {
		const [row] = await db.insert(cronRun).values({ job }).returning({ id: cronRun.id });
		return row.id;
	} catch (error) {
		console.error(`[cron-run] could not record the start of ${job}`, error);
		return null;
	}
};

/** Finishes a run record and drops the job's runs beyond the newest RUNS_KEPT. */
export const finishCronRun = async (
	id: string | null,
	{ failed, summary }: { failed: boolean; summary: Record<string, unknown> }
) => {
	if (!id) return;
	try {
		const [row] = await db
			.update(cronRun)
			.set({ status: failed ? 'failed' : 'succeeded', finishedAt: new Date(), summary })
			.where(eq(cronRun.id, id))
			.returning({ job: cronRun.job });
		if (!row) return;
		await db.execute(sql`
			DELETE FROM ${cronRun} WHERE ${cronRun.job} = ${row.job} AND ${cronRun.id} NOT IN (
				SELECT ${cronRun.id} FROM ${cronRun} WHERE ${cronRun.job} = ${row.job}
				ORDER BY ${cronRun.startedAt} DESC LIMIT ${RUNS_KEPT}
			)`);
	} catch (error) {
		console.error('[cron-run] could not record the end of a run', error);
	}
};

/** Error message for a run summary: the message only, never a stack or request data. */
export const describeCronError = (error: unknown) =>
	error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
