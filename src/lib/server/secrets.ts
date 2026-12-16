import { SecretType } from '@scrt-link/core';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import { generateRandomAlphanumericString, scryptHash } from '#lib/crypto.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { UsageChannel, UsageMetric } from '#lib/data/usage.ts';
import type { SecretFormSchema } from '#lib/validators/formSchemas.ts';

import { type AuditActor, type AuditRequestContext, recordAuditEvent } from './audit';
import { db } from './db';
import { secret, stats } from './db/schema';
import { tryRecordUsage } from './usage';

// Returns the TypeScript property name (camelCase) used by Drizzle's onConflictDoUpdate set.
// Column.name returns the SQL snake_case name which Drizzle does not recognize in set objects.
const getSecretTypeStatsKey = (
	secretType?: SecretType
):
	| keyof Pick<
			typeof stats.$inferInsert,
			'textSecrets' | 'fileSecrets' | 'redirectSecrets' | 'snapSecrets' | 'neogramSecrets'
	  >
	| null => {
	switch (secretType) {
		case SecretType.TEXT:
			return 'textSecrets';
		case SecretType.FILE:
			return 'fileSecrets';
		case SecretType.REDIRECT:
			return 'redirectSecrets';
		case SecretType.SNAP:
			return 'snapSecrets';
		case SecretType.NEOGRAM:
			return 'neogramSecrets';
		default:
			return null;
	}
};

const getSecretTypeStatsColumn = (secretType?: SecretType) => {
	switch (secretType) {
		case SecretType.TEXT:
			return stats.textSecrets;
		case SecretType.FILE:
			return stats.fileSecrets;
		case SecretType.REDIRECT:
			return stats.redirectSecrets;
		case SecretType.SNAP:
			return stats.snapSecrets;
		case SecretType.NEOGRAM:
			return stats.neogramSecrets;
		default:
			return null;
	}
};

type SaveSecret = {
	userId?: string;
	secretRequest: SecretFormSchema;
	secretType?: SecretType;
	whiteLabelSiteId?: string;
	/** Set when the secret is attributed to an org (resolveAuditOrganizationId). */
	audit?: {
		organizationId: string | null;
		actor: AuditActor;
		context: AuditRequestContext;
		source: 'web' | 'api' | 'mcp';
	};
};
export const saveSecret = async ({
	userId,
	secretRequest,
	secretType,
	whiteLabelSiteId,
	audit
}: SaveSecret) => {
	const { content, publicNote, password, secretIdHash, meta, expiresIn, publicKey, viewLimit } =
		secretRequest;

	let passwordHash: string | undefined;
	if (password) {
		passwordHash = await scryptHash(password);
	}

	// Attach user to secret, if exists
	const receiptId = generateRandomAlphanumericString(8);

	// Build type-specific stats increment using TypeScript property names (not SQL column names).
	const typeColumn = getSecretTypeStatsColumn(secretType);
	const typeKey = getSecretTypeStatsKey(secretType);
	const typeInitial = typeKey ? { [typeKey]: 1 } : {};
	const typeIncrement = typeColumn && typeKey ? { [typeKey]: sql`${typeColumn} + 1` } : {};

	const result = await db.transaction(async (tx) => {
		const [row] = await tx
			.insert(secret)
			.values({
				secretIdHash,
				meta,
				content,
				publicNote,
				passwordHash,
				expiresAt: new Date(Date.now() + expiresIn),
				publicKey,
				viewLimit,
				receiptId,
				userId: userId,
				whiteLabelSiteId: whiteLabelSiteId,
				organizationId: audit?.organizationId ?? null
			})
			.returning();

		if (audit?.organizationId) {
			await recordAuditEvent(
				{
					organizationId: audit.organizationId,
					action: AuditAction.SECRET_CREATED,
					actor: audit.actor,
					target: { type: 'secret', id: receiptId },
					whiteLabelSiteId,
					context: audit.context,
					metadata: {
						secretType: secretType ?? SecretType.TEXT,
						viewLimit: row.viewLimit,
						expiresAt: row.expiresAt.toISOString(),
						passwordProtected: Boolean(passwordHash),
						source: audit.source
					}
				},
				tx
			);
		}

		// Global stats
		await tx
			.insert(stats)
			.values({ id: 1, scope: 'global', totalSecrets: 1, ...typeInitial })
			.onConflictDoUpdate({
				target: stats.id,
				set: { totalSecrets: sql`${stats.totalSecrets} + 1`, ...typeIncrement }
			});

		// Individual user stats
		if (userId) {
			await tx
				.insert(stats)
				.values({ userId, scope: 'user', totalSecrets: 1, ...typeInitial })
				.onConflictDoUpdate({
					target: stats.userId,
					set: { totalSecrets: sql`${stats.totalSecrets} + 1`, ...typeIncrement }
				});
		}

		// WhiteLabel stats
		if (whiteLabelSiteId) {
			await tx
				.insert(stats)
				.values({ whiteLabelSiteId, scope: 'whiteLabel', totalSecrets: 1, ...typeInitial })
				.onConflictDoUpdate({
					target: stats.whiteLabelSiteId,
					set: { totalSecrets: sql`${stats.totalSecrets} + 1`, ...typeIncrement }
				});
		}

		return row;
	});

	// After the commit and best-effort: a failing counter (e.g. a database that misses
	// the usage_counter migration) must never lose the secret.
	await Promise.all([
		tryRecordUsage(UsageMetric.SECRET_CREATED, { dimension: secretType ?? SecretType.TEXT }),
		tryRecordUsage(UsageMetric.SECRET_CREATED_VIA, {
			dimension: whiteLabelSiteId ? UsageChannel.WHITE_LABEL : (audit?.source ?? UsageChannel.WEB)
		})
	]);

	return { receiptId, expiresIn, expiresAt: result.expiresAt };
};

type FetchSecrets = {
	userId: string;
	whiteLabelSiteId?: string;
};
export const fetchSecrets = async ({ userId, whiteLabelSiteId }: FetchSecrets) => {
	// In case we are on a white-label site, we filter secrets accordingly
	const conditions = [eq(secret.userId, userId)];

	if (whiteLabelSiteId) {
		conditions.push(eq(secret.whiteLabelSiteId, whiteLabelSiteId));
	} else {
		conditions.push(isNull(secret.whiteLabelSiteId));
	}

	// Select only what the list shows: `content` and `meta` hold the encrypted secret and
	// can be large, and the list only needs to know whether `meta` is gone (destroyed).
	return await db
		.select({
			receiptId: secret.receiptId,
			expiresAt: secret.expiresAt,
			retrievedAt: secret.retrievedAt,
			publicNote: secret.publicNote,
			destroyed: sql<boolean>`coalesce(${secret.meta}, '') = ''`
		})
		.from(secret)
		.where(and(...conditions))
		.orderBy(desc(secret.expiresAt));
};
