import { type Action, error } from '@sveltejs/kit';
import { and, desc, eq, lt, sql } from 'drizzle-orm';

import { redirectLocalized } from '#lib/i18n.ts';
import { type EmailVerificationRequest, emailVerificationRequest } from '#lib/server/db/schema.ts';

import { generateOtp, scryptHash, verifyPassword } from '../crypto';
import { setEmailVerificationCookie } from './cookies';
import { db } from './db';
import { sendVerificationEmail } from './transactional-email';

export const createEmailVerificationRequestAndRedirect = async (
	event: Parameters<Action>[0],
	email: string
) => {
	setEmailVerificationCookie(event, email);

	await createEmailVerificationRequest(email);
	return redirectLocalized(303, '/verify-email');
};

export async function createEmailVerificationRequest(
	email: string
): Promise<EmailVerificationRequest> {
	const expiresAt = new Date(Date.now() + 1000 * 60 * 10); // 10 minutes

	const code = generateOtp();
	try {
		const hashedCode = await scryptHash(code);
		const [request] = await db
			.insert(emailVerificationRequest)
			.values({ codeHash: hashedCode, email, expiresAt })
			.returning();

		await sendVerificationEmail(email, code);

		return request;
	} catch (e) {
		console.error(e);
		error(500, `Something went wrong. Couldn't send email verification code.`);
	}
}

export async function deleteEmailVerificationRequests(email: string) {
	return await db.delete(emailVerificationRequest).where(eq(emailVerificationRequest.email, email));
}

/** Wrong guesses a code allows before it is deleted and a new one must be requested. */
export const MAX_EMAIL_VERIFICATION_ATTEMPTS = 5;

export type EmailVerificationCheck = 'valid' | 'invalid' | 'expired' | 'missing';

/**
 * Checks a code against the latest request for `email`. Every check claims an
 * attempt in the same statement that checks the count, so parallel guesses
 * can't exceed MAX_EMAIL_VERIFICATION_ATTEMPTS. A code whose attempts run out
 * is deleted. The caller deletes the requests once a valid code has been used.
 */
export async function checkEmailVerificationCode(
	email: string,
	code: string
): Promise<EmailVerificationCheck> {
	const [latest] = await db
		.select()
		.from(emailVerificationRequest)
		.where(eq(emailVerificationRequest.email, email))
		.orderBy(desc(emailVerificationRequest.expiresAt))
		.limit(1);

	if (!latest) return 'missing';
	if (latest.expiresAt < new Date()) return 'expired';

	const [claimed] = await db
		.update(emailVerificationRequest)
		.set({ attempts: sql`${emailVerificationRequest.attempts} + 1` })
		.where(
			and(
				eq(emailVerificationRequest.id, latest.id),
				lt(emailVerificationRequest.attempts, MAX_EMAIL_VERIFICATION_ATTEMPTS)
			)
		)
		.returning();

	if (!claimed) {
		await deleteEmailVerificationRequests(email);
		return 'invalid';
	}

	if (await verifyPassword(code, claimed.codeHash)) return 'valid';

	if (claimed.attempts >= MAX_EMAIL_VERIFICATION_ATTEMPTS) {
		await deleteEmailVerificationRequests(email);
	}
	return 'invalid';
}
