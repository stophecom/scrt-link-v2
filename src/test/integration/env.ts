import { loadEnv } from 'vite';

/**
 * Resolves the test database URL exactly as Vitest will (mode `test`, so
 * `.env.test` wins over `.env`; a POSTGRES_URL already in the process env, as in
 * CI, wins over both) and refuses anything that doesn't look like a throwaway
 * test database, because every integration test truncates all tables.
 */
export const getTestDatabaseUrl = () => {
	const url = process.env.POSTGRES_URL ?? loadEnv('test', process.cwd(), '').POSTGRES_URL;
	if (!url) {
		throw new Error('POSTGRES_URL is not set for integration tests (see .env.test).');
	}

	const database = new URL(url).pathname.replace(/^\//, '');
	if (!/test/i.test(database)) {
		throw new Error(
			`Refusing to run integration tests against database "${database}": ` +
				`its name must contain "test", since every test truncates all tables.`
		);
	}

	return url;
};
