import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { scryptHash } from '#lib/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { user, userEncryptionKey } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));

const { setPassword } = await import('./actions');

// Auth verifiers as the client derives them (64 hex chars); the values don't matter here.
const CURRENT = 'a'.repeat(64);
const NEXT = 'b'.repeat(64);
const OLD_SALT = '0'.repeat(32);
const NEW_SALT = '1'.repeat(32);

const encryptedUser = async () => {
	const owner = await createUser({
		passwordHash: await scryptHash(CURRENT),
		authVersion: 2,
		encryptionEnabled: true
	});
	await db
		.insert(userEncryptionKey)
		.values({ userId: owner.id, pdkSalt: OLD_SALT, encryptedMasterKey: 'mk-wrapped-by-old-pdk' });
	return owner;
};

const stored = async (userId: string) => {
	const [row] = await db
		.select({ passwordHash: user.passwordHash, key: userEncryptionKey })
		.from(user)
		.innerJoin(userEncryptionKey, eq(userEncryptionKey.userId, user.id))
		.where(eq(user.id, userId));
	return row;
};

describe('setPassword with encryption enabled', () => {
	test('changes the password and re-wraps the master key together', async () => {
		const owner = await encryptedUser();

		const result = (await invoke(setPassword, {
			superform: {
				currentPassword: CURRENT,
				password: NEXT,
				pdkSalt: NEW_SALT,
				encryptedMasterKey: 'mk-wrapped-by-new-pdk'
			},
			locals: { user: sessionUser(owner) }
		})) as { status?: number };

		expect(result.status).toBeUndefined();
		const row = await stored(owner.id);
		expect(row.key.pdkSalt).toBe(NEW_SALT);
		expect(row.key.encryptedMasterKey).toBe('mk-wrapped-by-new-pdk');
	});

	test("refuses a new password without the re-wrapped master key (it'd lock the user out)", async () => {
		const owner = await encryptedUser();
		const before = await stored(owner.id);

		const result = (await invoke(setPassword, {
			superform: { currentPassword: CURRENT, password: NEXT },
			locals: { user: sessionUser(owner) }
		})) as { status?: number };

		expect(result.status).toBe(400);
		// Password and key stay as they were, still matching each other.
		expect(await stored(owner.id)).toEqual(before);
	});
});
