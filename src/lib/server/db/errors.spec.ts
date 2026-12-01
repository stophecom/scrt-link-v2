import { describe, expect, it } from 'vitest';

import { getPostgresErrorCode, PG_UNIQUE_VIOLATION } from './errors';

// Mirrors drizzle-orm's DrizzleQueryError, which wraps the driver error in `cause`.
class DrizzleQueryErrorStub extends Error {
	constructor(cause: unknown) {
		super('Failed query');
		this.cause = cause;
	}
}

describe('getPostgresErrorCode', () => {
	it('reads the code off a bare postgres error', () => {
		expect(getPostgresErrorCode(Object.assign(new Error('dupe'), { code: '23505' }))).toBe(
			PG_UNIQUE_VIOLATION
		);
	});

	it('unwraps a drizzle-wrapped postgres error', () => {
		const pgError = Object.assign(new Error('duplicate key value'), { code: '23505' });

		expect(getPostgresErrorCode(new DrizzleQueryErrorStub(pgError))).toBe(PG_UNIQUE_VIOLATION);
	});

	it('unwraps nested causes', () => {
		const pgError = Object.assign(new Error('duplicate key value'), { code: '23505' });

		expect(
			getPostgresErrorCode(new DrizzleQueryErrorStub(new DrizzleQueryErrorStub(pgError)))
		).toBe(PG_UNIQUE_VIOLATION);
	});

	it('returns undefined when no code is present', () => {
		expect(getPostgresErrorCode(new Error('nope'))).toBeUndefined();
		expect(getPostgresErrorCode(undefined)).toBeUndefined();
		expect(getPostgresErrorCode(null)).toBeUndefined();
	});

	it('does not loop on a cyclic cause chain', () => {
		const error = new Error('cyclic');
		error.cause = error;

		expect(getPostgresErrorCode(error)).toBeUndefined();
	});
});
