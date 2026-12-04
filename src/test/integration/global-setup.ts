import { execFileSync } from 'node:child_process';

import postgres from 'postgres';

import { getTestDatabaseUrl } from './env';

/** Waits for the test database, then pushes the current Drizzle schema to it. */
export default async function setup() {
	const url = getTestDatabaseUrl();
	process.env.POSTGRES_URL = url;

	const sql = postgres(url, { max: 1, onnotice: () => {} });
	try {
		await sql`select 1`;
	} catch (e) {
		throw new Error(
			`Integration test database unreachable at ${new URL(url).host}. ` +
				`Start it with \`pnpm db:test:start\`.\n${(e as Error).message}`
		);
	} finally {
		await sql.end();
	}

	execFileSync('pnpm', ['exec', 'drizzle-kit', 'push', '--force'], {
		env: { ...process.env, POSTGRES_URL: url },
		stdio: 'pipe'
	});
}
