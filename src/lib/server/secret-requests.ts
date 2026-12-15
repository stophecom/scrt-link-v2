import { SecretType } from '@scrt-link/core';
import { error } from '@sveltejs/kit';
import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import { generateRandomAlphanumericString } from '#lib/crypto.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { UsageMetric } from '#lib/data/usage.ts';
import type { SecretRequestFormSchema } from '#lib/validators/formSchemas.ts';

import {
	type AuditActor,
	type AuditRequestContext,
	recordAuditEvent,
	tryRecordAuditEvent
} from './audit';
import { db } from './db';
import { type SecretRequest, secretRequest, stats, user } from './db/schema';
import { getEffectiveTierForUser } from './organization';
import { tryRecordUsage } from './usage';

const maskEmail = (email: string) => {
	const [local, domain] = email.split('@');
	if (!local || !domain) return '***';
	return `${local[0]}***@${domain}`;
};

/** Who acts on a request (the signed-in owner, or their API key), for its audit events. */
export type SecretRequestAuditContext = {
	actor: Extract<AuditActor, { type: 'user' | 'api_key' }>;
	context: AuditRequestContext;
};

/**
 * A request made through the API by a client that keeps the RSA private key itself
 * (the MCP server). The server gets no wrapped private key and no owner copy of the
 * note, so only that client can read the answer. Text answers only.
 */
export type AgentSecretRequestData = Pick<
	SecretRequestFormSchema,
	'requestIdHash' | 'publicKey' | 'encryptedNote' | 'expiresIn'
>;

type SaveSecretRequest = {
	userId: string;
	data:
		| SecretRequestFormSchema
		| (AgentSecretRequestData & {
				encryptedPrivateKey?: undefined;
				encryptedNoteForOwner?: undefined;
				allowText: true;
				allowAttachment: false;
		  });
	/** Set when the request is attributed to an org (resolveAuditOrganizationId). */
	audit?: SecretRequestAuditContext & { organizationId: string | null; whiteLabelSiteId?: string };
};

export const saveSecretRequest = async ({ userId, data, audit }: SaveSecretRequest) => {
	const {
		requestIdHash,
		publicKey,
		encryptedPrivateKey,
		encryptedNote,
		encryptedNoteForOwner,
		allowText,
		allowAttachment,
		expiresIn
	} = data;

	const receiptId = generateRandomAlphanumericString(8);

	const result = await db.transaction(async (tx) => {
		const [row] = await tx
			.insert(secretRequest)
			.values({
				requestIdHash,
				publicKey,
				encryptedPrivateKey: encryptedPrivateKey ?? null,
				encryptedNote,
				encryptedNoteForOwner: encryptedNoteForOwner ?? null,
				allowText,
				allowAttachment,
				receiptId,
				expiresAt: new Date(Date.now() + expiresIn),
				userId,
				organizationId: audit?.organizationId ?? null
			})
			.returning();

		if (audit?.organizationId) {
			await recordAuditEvent(
				{
					organizationId: audit.organizationId,
					action: AuditAction.SECRET_REQUEST_CREATED,
					actor: audit.actor,
					target: { type: 'secret_request', id: receiptId },
					whiteLabelSiteId: audit.whiteLabelSiteId,
					context: audit.context,
					metadata: {
						allowText,
						allowAttachment,
						expiresAt: row.expiresAt.toISOString()
					}
				},
				tx
			);
		}

		// Global stats
		await tx
			.insert(stats)
			.values({ id: 1, scope: 'global' })
			.onConflictDoUpdate({
				target: stats.id,
				set: { totalSecretRequests: sql`${stats.totalSecretRequests} + 1` }
			});

		// User stats
		await tx
			.insert(stats)
			.values({ userId, scope: 'user' })
			.onConflictDoUpdate({
				target: stats.userId,
				set: { totalSecretRequests: sql`${stats.totalSecretRequests} + 1` }
			});

		return row;
	});

	// After the commit and best-effort, like in saveSecret.
	await tryRecordUsage(UsageMetric.SECRET_REQUEST_CREATED);

	return { id: result.id, receiptId, expiresAt: result.expiresAt, expiresIn };
};

export const loadSecretResponsePageData = async (requestIdHash: string) => {
	const request = await getSecretRequestByHash(requestIdHash);

	if (!request) {
		error(404, 'Request not found.');
	}

	if (request.expiresAt < new Date()) {
		error(410, 'This request has expired.');
	}

	// The requester bears the storage cost, so the attachment is capped by their plan.
	const effectiveTier = await getEffectiveTierForUser(
		request.userId,
		(request.requesterSubscriptionTier as TierOptions) ?? TierOptions.CONFIDENTIAL
	);
	const maxAttachmentSize = Number(getUserPlanLimits(effectiveTier)[SecretType.FILE]);

	return {
		publicKey: request.publicKey,
		encryptedNote: request.encryptedNote,
		allowText: request.allowText,
		allowAttachment: request.allowAttachment,
		maxAttachmentSize,
		requestIdHash,
		alreadyResponded: !!request.respondedAt,
		requesterName: request.requesterName,
		requesterEmail: maskEmail(request.requesterEmail),
		requesterEmailVerified: request.requesterEmailVerified
	};
};

export const getSecretRequestByHash = async (requestIdHash: string) => {
	const [result] = await db
		.select({
			id: secretRequest.id,
			requestIdHash: secretRequest.requestIdHash,
			publicKey: secretRequest.publicKey,
			encryptedPrivateKey: secretRequest.encryptedPrivateKey,
			encryptedNote: secretRequest.encryptedNote,
			allowText: secretRequest.allowText,
			allowAttachment: secretRequest.allowAttachment,
			wrappedResponseKey: secretRequest.wrappedResponseKey,
			encryptedResponseMeta: secretRequest.encryptedResponseMeta,
			encryptedResponseContent: secretRequest.encryptedResponseContent,
			encryptedResponseFile: secretRequest.encryptedResponseFile,
			responseFilePublicKey: secretRequest.responseFilePublicKey,
			expiresAt: secretRequest.expiresAt,
			respondedAt: secretRequest.respondedAt,
			viewedAt: secretRequest.viewedAt,
			userId: secretRequest.userId,
			receiptId: secretRequest.receiptId,
			createdAt: secretRequest.createdAt,
			requesterName: user.name,
			requesterEmail: user.email,
			requesterEmailVerified: user.emailVerified,
			requesterSubscriptionTier: user.subscriptionTier
		})
		.from(secretRequest)
		.innerJoin(user, eq(secretRequest.userId, user.id))
		.where(eq(secretRequest.requestIdHash, requestIdHash));

	return result ?? null;
};

type SubmitResponse = {
	requestIdHash: string;
	encryptedResponseContent?: string;
	wrappedResponseKey: string;
	encryptedResponseMeta?: string;
	encryptedResponseFile?: string;
	responseFilePublicKey?: string;
};

export const submitSecretResponse = async (data: SubmitResponse) => {
	const [result] = await db
		.update(secretRequest)
		.set({
			encryptedResponseContent: data.encryptedResponseContent,
			wrappedResponseKey: data.wrappedResponseKey,
			encryptedResponseMeta: data.encryptedResponseMeta,
			encryptedResponseFile: data.encryptedResponseFile,
			responseFilePublicKey: data.responseFilePublicKey,
			respondedAt: new Date()
		})
		.where(
			and(
				eq(secretRequest.requestIdHash, data.requestIdHash),
				isNull(secretRequest.respondedAt) // Prevent overwriting existing response
			)
		)
		.returning();

	if (result) await tryRecordUsage(UsageMetric.SECRET_REQUEST_RESPONDED);
	return result ?? null;
};

export const getRequestById = async (requestId: string, userId: string) => {
	const [result] = await db
		.select()
		.from(secretRequest)
		.where(and(eq(secretRequest.id, requestId), eq(secretRequest.userId, userId)));

	return result ?? null;
};

// Only sets `viewedAt` once, so the timestamp reflects the first time the owner
// opened the response.
export const markRequestViewed = async (
	requestId: string,
	userId: string,
	audit?: SecretRequestAuditContext
) => {
	const [updated] = await db
		.update(secretRequest)
		.set({ viewedAt: new Date() })
		.where(
			and(
				eq(secretRequest.id, requestId),
				eq(secretRequest.userId, userId),
				isNull(secretRequest.viewedAt)
			)
		)
		.returning({
			organizationId: secretRequest.organizationId,
			receiptId: secretRequest.receiptId
		});

	if (audit && updated?.organizationId) {
		await tryRecordAuditEvent({
			organizationId: updated.organizationId,
			action: AuditAction.SECRET_REQUEST_RESPONSE_VIEWED,
			actor: audit.actor,
			target: { type: 'secret_request', id: updated.receiptId },
			context: audit.context
		});
	}
};

export const fetchUserRequests = async (userId: string) => {
	const requests = await db
		.select()
		.from(secretRequest)
		.where(eq(secretRequest.userId, userId))
		.orderBy(desc(secretRequest.createdAt));

	return requests.map((r) => ({
		id: r.id,
		receiptId: r.receiptId ?? null,
		hasNote: !!r.encryptedNote,
		hasAttachment: !!r.encryptedResponseFile,
		// Made by an AI agent that kept the private key: only it can read the answer.
		heldByAgent: r.encryptedPrivateKey === null,
		encryptedNoteForOwner: r.encryptedNoteForOwner ?? null,
		expiresAt: r.expiresAt,
		respondedAt: r.respondedAt,
		viewedAt: r.viewedAt,
		createdAt: r.createdAt,
		status: getRequestStatus(r)
	}));
};

export const getRequestStatus = (
	request: Pick<SecretRequest, 'respondedAt' | 'viewedAt' | 'expiresAt'>
) => {
	if (request.viewedAt) return 'viewed' as const;
	if (request.respondedAt) return 'responded' as const;
	if (request.expiresAt < new Date()) return 'expired' as const;
	return 'pending' as const;
};

export const deleteSecretRequest = async (
	requestId: string,
	userId: string,
	audit?: SecretRequestAuditContext
) => {
	const [result] = await db
		.delete(secretRequest)
		.where(and(eq(secretRequest.id, requestId), eq(secretRequest.userId, userId)))
		.returning();

	if (audit && result?.organizationId) {
		await tryRecordAuditEvent({
			organizationId: result.organizationId,
			action: AuditAction.SECRET_REQUEST_DELETED,
			actor: audit.actor,
			target: { type: 'secret_request', id: result.receiptId },
			context: audit.context
		});
	}

	return result ?? null;
};

export const countUnreadResponses = async (userId: string) => {
	const [result] = await db
		.select({ count: count() })
		.from(secretRequest)
		.where(
			and(
				eq(secretRequest.userId, userId),
				isNull(secretRequest.viewedAt),
				isNotNull(secretRequest.respondedAt),
				// Agent answers are for the agent, not the owner's inbox.
				isNotNull(secretRequest.encryptedPrivateKey)
			)
		);

	return result?.count ?? 0;
};

// --- Agent-held requests (API) ---

/** An agent-held request of this user, by receipt id. Browser-made requests are excluded. */
export const getAgentRequest = async (receiptId: string, userId: string) => {
	const [row] = await db
		.select()
		.from(secretRequest)
		.where(
			and(
				eq(secretRequest.receiptId, receiptId),
				eq(secretRequest.userId, userId),
				isNull(secretRequest.encryptedPrivateKey)
			)
		);
	return row ?? null;
};

/** The user's agent-held requests, newest first, as metadata only. */
export const listAgentRequests = async (userId: string) => {
	const rows = await db
		.select({
			receiptId: secretRequest.receiptId,
			createdAt: secretRequest.createdAt,
			expiresAt: secretRequest.expiresAt,
			respondedAt: secretRequest.respondedAt,
			viewedAt: secretRequest.viewedAt
		})
		.from(secretRequest)
		.where(and(eq(secretRequest.userId, userId), isNull(secretRequest.encryptedPrivateKey)))
		.orderBy(desc(secretRequest.createdAt));

	return rows.map(({ viewedAt, ...row }) => ({
		...row,
		status: getRequestStatus({ ...row, viewedAt })
	}));
};
