import { count } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';

import { createUser } from './factories';

describe('integration harness', () => {
	test('writes to the test database', async () => {
		await createUser();
		const [{ value }] = await db.select({ value: count() }).from(user);
		expect(value).toBe(1);
	});

	test('truncates between tests', async () => {
		const [{ value }] = await db.select({ value: count() }).from(user);
		expect(value).toBe(0);
	});
});
