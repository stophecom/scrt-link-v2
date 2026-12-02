import { sql } from 'drizzle-orm';
import { beforeEach } from 'vitest';

import { db } from '$lib/server/db';

import { getTestDatabaseUrl } from './env';

// Re-checked here because `db` reads POSTGRES_URL through `$env/dynamic/private`.
getTestDatabaseUrl();

beforeEach(async () => {
	const rows = await db.execute<{ tablename: string }>(
		sql`select tablename from pg_tables where schemaname = 'public'`
	);
	const tables = rows.map(({ tablename }) => `"${tablename}"`);
	if (tables.length) {
		await db.execute(sql.raw(`truncate table ${tables.join(', ')} restart identity cascade`));
	}
});
