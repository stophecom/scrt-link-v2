import { sql } from 'drizzle-orm';
import { beforeEach } from 'vitest';

import { db } from '#lib/server/db/index.ts';

import { getTestDatabaseUrl } from './env';

// Re-checked here because `db` reads POSTGRES_URL through `$app/env/private`.
getTestDatabaseUrl();

beforeEach(async () => {
	const rows = await db.execute<{ tablename: string }>(
		sql`select tablename from pg_tables where schemaname = 'public'`
	);
	const tables = rows.map(({ tablename }) => `"${tablename}"`);
	if (tables.length) {
		await db.execute(sql.raw(`truncate table ${tables.join(', ')} restart identity cascade`));
		// saveSecret writes the global stats row with an explicit `id: 1`, which
		// doesn't advance the serial sequence; start it past that row, as it is on
		// any database that has already stored a secret.
		await db.execute(sql`select setval(pg_get_serial_sequence('stats', 'id'), 1)`);
	}
});
