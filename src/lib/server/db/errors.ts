import type { PostgresError } from 'postgres';

export const PG_UNIQUE_VIOLATION = '23505';

/**
 * Drizzle wraps every driver error in a `DrizzleQueryError`, keeping the original
 * postgres error on `cause`. Reading `.code` off the thrown error therefore yields
 * `undefined` and hides the actual Postgres error. Walk the cause chain instead.
 */
export const getPostgresErrorCode = (error: unknown): string | undefined => {
	let current: unknown = error;

	// Guard against cyclic cause chains.
	for (let depth = 0; current && depth < 5; depth++) {
		const code = (current as PostgresError)?.code;
		if (typeof code === 'string') {
			return code;
		}
		current = (current as { cause?: unknown })?.cause;
	}

	return undefined;
};
