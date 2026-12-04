// Applies pending SQL migrations from ./drizzle to the database.
//
// Runs on Vercel builds (see `buildCommand` in vercel.json), after `pnpm build` so the
// window in which the old deployment serves traffic against the new schema is as short
// as possible. Each run applies all pending migrations in one transaction: if one
// fails, none is applied and the build (and so the deployment) fails.
//
// On Vercel it migrates only Production (main) and the `dev` custom environment
// (dev.scrt.link). Feature-branch previews share one Preview database, so migrating it
// from unmerged branches would break other previews and leave abandoned changes behind.
//
// Locally: `pnpm db:migrate` (reads POSTGRES_URL from the environment or .env).

import fs from 'node:fs';

import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const MIGRATIONS_FOLDER = './drizzle';
// Arbitrary constant: concurrent builds (e.g. dev + production) wait for each other.
const LOCK_ID = 7_314_002_114;
// Vercel environments whose database is migrated on deploy (VERCEL_TARGET_ENV values).
const MIGRATED_ENVIRONMENTS = ['production', 'dev'];

if (process.env.VERCEL) {
	const target = process.env.VERCEL_TARGET_ENV;
	if (!MIGRATED_ENVIRONMENTS.includes(target ?? '')) {
		console.log(
			`[db-migrate] Skipped: Vercel environment "${target}" is not migrated on deploy ` +
				`(only ${MIGRATED_ENVIRONMENTS.join(', ')})`
		);
		process.exit(0);
	}
}

if (fs.existsSync('.env') && !process.env.VERCEL) process.loadEnvFile('.env');

// DDL should not go through a transaction-mode pooler (Neon's pooled URL): prefer the
// direct connection when the Neon integration provides one.
const url =
	process.env.POSTGRES_URL_NON_POOLING ||
	process.env.POSTGRES_DATABASE_URL_UNPOOLED ||
	process.env.POSTGRES_URL;

if (!url) {
	console.error('[db-migrate] POSTGRES_URL is not set');
	process.exit(1);
}

const client = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
const db = drizzle({ client });

/**
 * Databases created before migrations existed were set up with `drizzle-kit push`, so
 * they already have the schema of the first migration (0000_baseline) but no record
 * of it. Record it as applied instead of running it (which would fail on CREATE TABLE).
 */
async function baselineIfNeeded() {
	const [{ hasMigrations }] = await client`
		select to_regclass('drizzle.__drizzle_migrations') is not null as "hasMigrations"`;
	if (hasMigrations) {
		const [{ n }] = await client`select count(*)::int as n from drizzle.__drizzle_migrations`;
		if (n > 0) return;
	}

	const [{ hasSchema }] = await client`
		select to_regclass('public.user') is not null as "hasSchema"`;
	if (!hasSchema) return; // Empty database: run every migration, baseline included.

	const [baseline] = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
	await client`create schema if not exists drizzle`;
	await client`
		create table if not exists drizzle.__drizzle_migrations (
			id serial primary key, hash text not null, created_at bigint)`;
	await client`
		insert into drizzle.__drizzle_migrations (hash, created_at)
		values (${baseline.hash}, ${baseline.folderMillis})`;
	console.log('[db-migrate] Existing schema found: recorded 0000_baseline as applied');
}

async function appliedCount() {
	const [{ n }] = await client`select count(*)::int as n from drizzle.__drizzle_migrations`;
	return n;
}

/**
 * Fails if the database has applied a migration that is no longer in ./drizzle, e.g.
 * after a `git revert` of a deployed migration. Deleting the file does not undo the
 * change in the database, so the code would expect a schema the database no longer has.
 */
async function assertNoDeletedMigrations() {
	const [{ hasMigrations }] = await client`
		select to_regclass('drizzle.__drizzle_migrations') is not null as "hasMigrations"`;
	if (!hasMigrations) return;

	const journal = JSON.parse(fs.readFileSync(`${MIGRATIONS_FOLDER}/meta/_journal.json`, 'utf8'));
	const inRepo = new Set(journal.entries.map((entry) => String(entry.when)));
	const applied = await client`
		select created_at::text as "createdAt" from drizzle.__drizzle_migrations`;
	const deleted = applied.filter((row) => !inRepo.has(row.createdAt));
	if (deleted.length === 0) return;

	throw new Error(
		`${deleted.length} migration(s) applied to this database are missing from ./drizzle ` +
			`(created_at ${deleted.map((row) => row.createdAt).join(', ')}). ` +
			'A deployed migration was deleted or reverted. Restore its files and undo the ' +
			'change with a new migration instead.'
	);
}

try {
	const { host, pathname } = new URL(url);
	console.log(`[db-migrate] Target ${host}${pathname}`);

	await db.execute(sql`select pg_advisory_lock(${LOCK_ID})`);
	await baselineIfNeeded();
	await assertNoDeletedMigrations();
	const before = await appliedCount().catch(() => 0);
	await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
	const after = await appliedCount();
	const total = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).length;

	console.log(`[db-migrate] Applied ${after - before} migration(s); ${after}/${total} recorded`);
	if (after < total) {
		// drizzle only applies migrations newer than the latest applied one, so an older
		// migration merged after a newer one was applied is skipped. Fail loudly.
		throw new Error(
			`${total - after} migration(s) were skipped: a migration older than the latest ` +
				'applied one was added. Regenerate it on top of the current migrations.'
		);
	}
} catch (e) {
	console.error('[db-migrate] Failed:', e instanceof Error ? e.message : e);
	process.exitCode = 1;
} finally {
	await client.end();
}
