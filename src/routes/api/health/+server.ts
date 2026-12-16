// Public health check for uptime monitors (UptimeRobot): runs on the server and
// answers 200 when the database and file storage respond, 503 when either does not.
//
// The homepage can load while Postgres or S3 is down, so a monitor on `/` stays green
// through an outage that stops every secret. Monitor this path instead, with a keyword
// check for `"status":"ok"`.
//
// Public, so it returns only up/down per part: no error messages, latencies or hosts.

import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';

import { checkDatabase, checkStorage } from '#lib/server/admin-monitoring.ts';

export const GET: RequestHandler = async () => {
	const [database, storage] = await Promise.all([checkDatabase(), checkStorage()]);
	const checks = {
		database: database.status === 'ok' ? 'ok' : 'down',
		storage: storage.status === 'ok' ? 'ok' : 'down'
	} as const;
	const up = Object.values(checks).every((status) => status === 'ok');

	if (!up) console.error('Health check failed.', { database, storage });

	return json(
		{ status: up ? 'ok' : 'down', checks },
		{
			status: up ? 200 : 503,
			// A cached "ok" would hide an outage from the monitor.
			headers: { 'cache-control': 'no-store' }
		}
	);
};
