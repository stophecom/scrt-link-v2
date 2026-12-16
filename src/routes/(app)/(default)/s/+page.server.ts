import { error } from '@sveltejs/kit';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { fail, message, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { verifyPassword } from '#lib/crypto.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { UsageMetric } from '#lib/data/usage.ts';
import { m } from '#lib/paraglide/messages.js';
import { isSecretServedFrom } from '#lib/secret-policy.ts';
import {
	type AuditEventInput,
	auditRequestContext,
	tryRecordAuditEvent
} from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { secret as secretSchema, user as userSchema, userSettings } from '#lib/server/db/schema.ts';
import { devLog } from '#lib/server/logger.ts';
import { sendReadReceiptEmail } from '#lib/server/transactional-email.ts';
import { tryRecordUsage } from '#lib/server/usage.ts';
import { revealSecretFormSchema } from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

const MAX_PASSWORD_ATTEMPTS = 5;

export const load: PageServerLoad = async () => {
	return {
		form: await superValidate(zod4(revealSecretFormSchema()))
	};
};

export const actions: Actions = {
	default: async (event) => {
		// We make password optional since not all secrets are encrypted with an extra password.
		const partialSchema = revealSecretFormSchema().partial({ password: true });
		const form = await superValidate(event.request, zod4(partialSchema));

		const { password, secretIdHash } = form.data;

		if (!form.valid) {
			return fail(400, { form });
		}

		const [result] = await db
			.select()
			.from(secretSchema)
			.leftJoin(userSchema, eq(userSchema.id, secretSchema.userId))
			.where(eq(secretSchema.secretIdHash, secretIdHash));

		if (!result) {
			error(400, `No secret for id ${secretIdHash}.`);
		}

		// A secret is only served on the origin it was created on. This action backs
		// both the main app's /s and every white-label site's /s, so without the check
		// any secret — a main-app redirect secret included — could be opened through a
		// tenant's page and rendered or followed under that tenant's trusted domain.
		// Answer exactly like a missing secret, before any view or password attempt
		// is counted, so the check reveals nothing.
		if (!isSecretServedFrom(result.secret.whiteLabelSiteId, event.locals.whiteLabelSite?.id)) {
			error(400, `No secret for id ${secretIdHash}.`);
		}

		const { passwordHash, meta, content, expiresAt, userId, receiptId, retrievedAt } =
			result.secret;

		// Recipients are anonymous: by default only their country is recorded (plus
		// IP and user agent where the org opted in, see recordAuditEvents).
		const organizationId = result.secret.organizationId;
		const recordRecipientEvent = (
			action: AuditEventInput['action'],
			metadata?: Record<string, unknown>
		) =>
			organizationId
				? tryRecordAuditEvent({
						organizationId,
						action,
						actor: { type: 'anonymous' },
						target: { type: 'secret', id: receiptId },
						whiteLabelSiteId: result.secret.whiteLabelSiteId,
						context: { ...auditRequestContext(event), client: null },
						metadata
					})
				: Promise.resolve();

		// Secret already definitively exhausted (retrievedAt is immutable once set).
		if (retrievedAt !== null) {
			return message(
				form,
				{
					status: 'error',
					title: m.sad_arable_canary_mop(),
					description: m.stale_slow_halibut_spur()
				},
				{ status: 401 }
			);
		}

		// Secret has expired.
		if (expiresAt < new Date()) {
			return message(
				form,
				{
					status: 'error',
					title: m.sad_arable_canary_mop(),
					description: m.stale_slow_halibut_spur()
				},
				{ status: 401 }
			);
		}

		// Password-protected secrets. Each guess atomically claims one of
		// MAX_PASSWORD_ATTEMPTS slots *before* the password is checked, so parallel
		// guesses can't overrun the limit; a correct guess hands its slot back.
		if (passwordHash) {
			// Without a password nothing is counted or served: serving the ciphertext
			// would burn the secret for its recipient and let it be brute-forced
			// offline, outside the attempt limit.
			if (!password) {
				return message(
					form,
					{ status: 'error', title: m.flat_novel_alpaca_scold() },
					{ status: 401 }
				);
			}

			const [claimed] = await db
				.update(secretSchema)
				.set({ passwordAttempts: sql`${secretSchema.passwordAttempts} + 1` })
				.where(
					and(
						eq(secretSchema.secretIdHash, secretIdHash),
						lt(secretSchema.passwordAttempts, MAX_PASSWORD_ATTEMPTS)
					)
				)
				.returning({ passwordAttempts: secretSchema.passwordAttempts });

			if (!claimed) {
				return message(
					form,
					{
						status: 'error',
						title: m.teary_main_bee_praise(),
						description: m.vivid_vivid_peacock_slurp()
					},
					{ status: 401 }
				);
			}

			if (!(await verifyPassword(password, passwordHash))) {
				const attemptsLeft = MAX_PASSWORD_ATTEMPTS - claimed.passwordAttempts;
				await recordRecipientEvent(
					attemptsLeft > 0 ? AuditAction.SECRET_PASSWORD_FAILED : AuditAction.SECRET_LOCKED,
					{ attemptsLeft }
				);
				return message(
					form,
					attemptsLeft > 0
						? {
								status: 'error',
								title: m.flat_novel_alpaca_scold(),
								description: m.icy_heavy_toucan_harbor({ amount: attemptsLeft })
							}
						: {
								status: 'error',
								title: m.teary_main_bee_praise(),
								description: m.vivid_vivid_peacock_slurp()
							},
					{ status: 401 }
				);
			}

			await db
				.update(secretSchema)
				.set({ passwordAttempts: sql`${secretSchema.passwordAttempts} - 1` })
				.where(eq(secretSchema.secretIdHash, secretIdHash));
		}

		// Atomic conditional increment — only succeeds if a view slot is still available.
		// Postgres row-level locking serializes concurrent requests, preventing two simultaneous
		// requests from both claiming the last view slot.
		const [updated] = await db
			.update(secretSchema)
			.set({
				viewCount: sql`${secretSchema.viewCount} + 1`,
				retrievedAt: sql`CASE WHEN ${secretSchema.viewCount} + 1 >= ${secretSchema.viewLimit} THEN NOW() ELSE NULL END`
			})
			.where(
				and(
					eq(secretSchema.secretIdHash, secretIdHash),
					isNull(secretSchema.retrievedAt),
					lt(secretSchema.viewCount, secretSchema.viewLimit)
				)
			)
			.returning();

		if (updated?.retrievedAt) await tryRecordUsage(UsageMetric.SECRET_RETRIEVED);

		if (!updated) {
			// A concurrent request claimed the last slot between our SELECT and this UPDATE.
			return message(
				form,
				{
					status: 'error',
					title: m.sad_arable_canary_mop(),
					description: m.stale_slow_halibut_spur()
				},
				{ status: 401 }
			);
		}

		const newViewCount = updated.viewCount;
		const isLastView = updated.viewCount >= updated.viewLimit;

		await recordRecipientEvent(AuditAction.SECRET_VIEWED, {
			view: newViewCount,
			viewLimit: updated.viewLimit,
			final: isLastView
		});

		// Read receipts — sent after the successful DB update.
		if (userId) {
			try {
				const [userWithSettings] = await db
					.select()
					.from(userSettings)
					.where(eq(userSettings.userId, userId));

				if (!userWithSettings) {
					throw Error('User has no settings.');
				}

				const { readReceipt, ntfyEndpoint, email } = userWithSettings;

				// Send receipt via email
				if (readReceipt === 'email' && receiptId) {
					if (!email) {
						throw Error('No email for read receipt.');
					}

					await sendReadReceiptEmail(email, receiptId, newViewCount, updated.viewLimit, isLastView);
				}

				// Send receipt via ntfy
				if (readReceipt === 'ntfy' && receiptId) {
					if (!ntfyEndpoint) {
						throw Error('No ntfyEndpoint for read receipt.');
					}
					const body = isLastView
						? m.vexed_early_lemming_engage()
						: m.aware_neat_moth_count({ viewCount: newViewCount, viewLimit: updated.viewLimit });

					await fetch(`https://ntfy.sh/${ntfyEndpoint}`, {
						method: 'POST',
						body: `${body} ${receiptId}`,
						headers: {
							Title: m.slimy_broad_dachshund_lock(),
							Priority: isLastView ? 'urgent' : 'default',
							Tags: isLastView ? 'fire' : 'eyes'
						}
					});

					devLog(`Send read receipt to ${ntfyEndpoint} endpoint.`);
				}
			} catch (e) {
				// We catch errors since it is not critical for the recipient
				console.error(e);
			}
		}

		return { form, meta, content };
	}
};
