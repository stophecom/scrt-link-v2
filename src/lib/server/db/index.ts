import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '$env/dynamic/private';

import * as schema from './schema';

if (!env.POSTGRES_URL) {
	throw new Error('POSTGRES_URL is not set');
}

// Fluid compute keeps function instances, and their pools, alive between requests.
// postgres.js never closes idle connections by default, so every instance of every
// deployment holds its connections until it is destroyed, which can use up the
// database's connection limit; new connections then queue until the function times out
// (seen as Vercel 504s on preview deployments).
const client = postgres(env.POSTGRES_URL, {
	idle_timeout: 20, // seconds: release connections an idle instance no longer needs
	max_lifetime: 60 * 30, // seconds: recycle long-lived connections
	connect_timeout: 10 // seconds: fail with a logged error before Vercel's 15 s function timeout
});
export const db = drizzle({ client, schema });
