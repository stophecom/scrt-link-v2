import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vitest';

import { scryptHash } from '#lib/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { emailVerificationRequest, session } from '#lib/server/db/schema.ts';
import { makeEvent } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/transactional-email.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/transactional-email.ts')>()),
	sendVerificationEmail: vi.fn(async () => {})
}));

const { verifyEmailVerificationCode, confirmEmailChange } =
	await import('#lib/server/form/actions.ts');
const { MAX_EMAIL_VERIFICATION_ATTEMPTS } = await import('#lib/server/email-verification.ts');

const CODE = '123456';
const WRONG = '000000';
const VERIFIER = 'a'.repeat(64);

const addCode = async (email: string, code = CODE) =>
	db.insert(emailVerificationRequest).values({
		email,
		codeHash: await scryptHash(code),
		expiresAt: new Date(Date.now() + 10 * 60 * 1000)
	});

async function run<E>(handler: (event: E) => unknown, init: Parameters<typeof makeEvent>[0]) {
	const { event } = makeEvent<E>(init);
	try {
		return await handler(event);
	} catch (e) {
		if (isRedirect(e)) return { redirect: e.location, status: e.status };
		throw e;
	}
}

const status = (result: unknown) => (result as { status?: number }).status;

describe('email verification code', () => {
	test('the right code signs in', async () => {
		const account = await createUser();
		await addCode(account.email);

		const result = await run(verifyEmailVerificationCode, {
			form: { email: account.email, code: CODE }
		});

		expect(result).toMatchObject({ status: 303 });
		expect(await db.select().from(session).where(eq(session.userId, account.id))).toHaveLength(1);
	});

	test('the code stops working after too many wrong guesses', async () => {
		const account = await createUser();
		await addCode(account.email);

		for (let i = 0; i < MAX_EMAIL_VERIFICATION_ATTEMPTS; i++) {
			const result = await run(verifyEmailVerificationCode, {
				form: { email: account.email, code: WRONG }
			});
			expect(status(result)).toBe(401);
		}

		const result = await run(verifyEmailVerificationCode, {
			form: { email: account.email, code: CODE }
		});

		expect(status(result)).toBe(401);
		expect(await db.select().from(session).where(eq(session.userId, account.id))).toHaveLength(0);
	});

	test('parallel guesses cannot exceed the limit', async () => {
		const account = await createUser();
		await addCode(account.email);

		await Promise.all(
			Array.from({ length: MAX_EMAIL_VERIFICATION_ATTEMPTS * 3 }, () =>
				run(verifyEmailVerificationCode, { form: { email: account.email, code: WRONG } })
			)
		);

		const result = await run(verifyEmailVerificationCode, {
			form: { email: account.email, code: CODE }
		});
		expect(status(result)).toBe(401);
	});

	test('changing the email stops accepting the code after too many wrong guesses', async () => {
		const account = await createUser({ passwordHash: await scryptHash(VERIFIER), authVersion: 2 });
		const newEmail = `new-${account.email}`;
		await addCode(newEmail);
		const form = (code: string) => ({
			email: newEmail,
			code,
			currentPassword: VERIFIER,
			newPasswordVerifier: 'b'.repeat(64)
		});

		for (let i = 0; i < MAX_EMAIL_VERIFICATION_ATTEMPTS; i++) {
			await run(confirmEmailChange, {
				form: form(WRONG),
				locals: { user: sessionUser(account) }
			});
		}
		const result = await run(confirmEmailChange, {
			form: form(CODE),
			locals: { user: sessionUser(account) }
		});

		expect(status(result)).toBe(401);
	});
});
