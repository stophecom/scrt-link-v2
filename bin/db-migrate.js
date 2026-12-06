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

// Prefer a direct (unpooled) connection. Through a transaction-mode pooler (PgBouncer),
// the session-level advisory lock below stays on the pooler's server connection after
// this script disconnects, and later runs wait until the pooler closes that connection.
const url =
	process.env.POSTGRES_URL_NON_POOLING ||
	process.env.POSTGRES_DATABASE_URL_UNPOOLED ||
	process.env.POSTGRES_URL;

if (!url) {
	console.error('[db-migrate] POSTGRES_URL is not set');
	process.exit(1);
}

// How long to wait for another migration run (e.g. a concurrent dev + production build).
const LOCK_WAIT_MS = 120_000;
const LOCK_POLL_MS = 2_000;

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

/** Sessions holding LOCK_ID (a bigint key: classid = high 32 bits, objid = low 32 bits). */
async function lockHolders() {
	return client`
		select l.pid, a.application_name as "app", a.client_addr::text as "addr",
			a.backend_start::text as "since"
		from pg_locks l left join pg_stat_activity a using (pid)
		where l.locktype = 'advisory' and l.granted and l.objsubid = 1
			and ((l.classid::bigint << 32) | l.objid::bigint) = ${LOCK_ID}`;
}

/**
 * Takes the migration lock, waiting up to LOCK_WAIT_MS for another run to finish. Fails
 * instead of hanging the build when the lock is held for longer, e.g. by a session left
 * behind on a pooler.
 */
async function acquireLock() {
	const deadline = Date.now() + LOCK_WAIT_MS;
	let waiting = false;
	for (;;) {
		const [{ locked }] = await client`select pg_try_advisory_lock(${LOCK_ID}) as locked`;
		if (locked) {
			if (waiting) console.log('[db-migrate] Lock acquired');
			return;
		}
		if (Date.now() >= deadline) {
			// Without the pg_read_all_stats role, details of other users' sessions read as null.
			const holders = await lockHolders().catch(() => []);
			const who = holders
				.map(
					(h) =>
						`pid ${h.pid} (${h.app || 'unknown app'}, ${h.addr ?? 'unknown address'}, ` +
						`connected ${h.since ?? 'at an unknown time'})`
				)
				.join('; ');
			throw new Error(
				`Migration lock still held after ${LOCK_WAIT_MS / 1000}s by ${who || 'an unknown session'}. ` +
					'If no other migration is running, end that session with ' +
					'`select pg_terminate_backend(<pid>)` and redeploy.'
			);
		}
		if (!waiting) {
			console.log('[db-migrate] Waiting for the migration lock held by another session...');
			waiting = true;
		}
		await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
	}
}

let locked = false;
try {
	const { host, pathname } = new URL(url);
	console.log(`[db-migrate] Target ${host}${pathname}`);

	await acquireLock();
	locked = true;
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
	// Release explicitly rather than relying on the session ending with the connection.
	if (locked) await client`select pg_advisory_unlock(${LOCK_ID})`.catch(() => {});
	await client.end();
}
