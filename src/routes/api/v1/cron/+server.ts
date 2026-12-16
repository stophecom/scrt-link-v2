import { timingSafeEqual } from 'node:crypto';

import { DeleteObjectCommand, paginateListObjectsV2 } from '@aws-sdk/client-s3';
import type { RequestHandler } from '@sveltejs/kit';
import { error, json } from '@sveltejs/kit';
import { and, eq, isNull, or } from 'drizzle-orm';
import { lte } from 'drizzle-orm';

import { SECRET_REQUEST_RETENTION_PERIOD_IN_DAYS } from '#lib/client/constants.ts';
import {
	API_KEY_EXPIRED_RETENTION_IN_DAYS,
	FILE_RETENTION_PERIOD_IN_DAYS
} from '#lib/constants.ts';
import { s3Client } from '#lib/s3.ts';
import { deleteExpiredAuditEvents, recordExpiryEvents } from '#lib/server/audit.ts';
import { syncAllContacts } from '#lib/server/crm.ts';
import {
	describeCronError,
	finishCronRun,
	NIGHTLY_JOB,
	startCronRun
} from '#lib/server/cron-run.ts';
import { db } from '#lib/server/db/index.ts';
import {
	apiKey,
	emailVerificationRequest,
	rateLimit,
	secret as secretSchema,
	secretRequest
} from '#lib/server/db/schema.ts';
import { purgeExpiredOAuthRows } from '#lib/server/oauth.ts';
import { deleteExpiredActiveDays } from '#lib/server/usage.ts';
import { CRON_HEARTBEAT_URL, CRON_SECRET } from '$app/env/private';
import { PUBLIC_S3_BUCKET } from '$app/env/public';

// Needs up to 300 s (the nightly CRM sync imports every user). That limit is set for
// the whole app in vite.config.ts: don't add a route-level `export const config`.

const BucketName = PUBLIC_S3_BUCKET;
const client = s3Client;

function subtractDays(date: Date, days: number) {
	date.setDate(date.getDate() - days);
	return date;
}

type ObjectList = { Key: string }[];

/**
 * Tells the heartbeat monitor (CRON_HEARTBEAT_URL) that the nightly run succeeded.
 * A failed ping is logged only: the cleanup itself has already happened.
 */
const sendHeartbeat = async () => {
	if (!CRON_HEARTBEAT_URL) return;
	try {
		const response = await fetch(CRON_HEARTBEAT_URL, { signal: AbortSignal.timeout(10_000) });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
	} catch (e) {
		console.error('Cron: Heartbeat ping failed.', e);
	}
};

/** Constant-time check of `Authorization: Bearer <CRON_SECRET>`; never passes for an unset secret. */
const isAuthorized = (authorization: string | null) => {
	if (!CRON_SECRET || !authorization) return false;
	const expected = Buffer.from(`Bearer ${CRON_SECRET}`);
	const actual = Buffer.from(authorization);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
};

/** Deletes S3 objects older than the retention period. */
const deleteExpiredFiles = async () => {
	const deleteFilesBeforeDate = subtractDays(new Date(), FILE_RETENTION_PERIOD_IN_DAYS);

	for await (const data of paginateListObjectsV2(
		{ client, pageSize: 1000 },
		{ Bucket: BucketName }
	)) {
		// An empty bucket (or page) has no `Contents`: nothing to delete.
		// Using "as ObjectList" b/c https://www.karltarvas.com/2021/03/11/typescript-array-filter-boolean.html
		const s3ObjectsToDelete = (data.Contents ?? [])
			.map(({ Key, LastModified }) => {
				if (LastModified && LastModified < deleteFilesBeforeDate) {
					if (typeof Key === 'string') {
						return { Key };
					}
				}
			})
			.filter(Boolean) as ObjectList;

		if (s3ObjectsToDelete.length) {
			console.log(`Cron: Start deleting files...`);
			// Using per-object DeleteObjectCommand instead of batch DeleteObjectsCommand:
			// flow.swiss rejects the checksum header that AWS SDK v3 attaches to the batch op.
			await Promise.all(
				s3ObjectsToDelete.map(({ Key }) =>
					client.send(new DeleteObjectCommand({ Bucket: BucketName, Key }))
				)
			);
			console.log(`Cron: Deleted ${s3ObjectsToDelete.length} files from S3.`);
		} else {
			console.log(`Cron: No files to delete from S3.`);
		}
	}
};

export const GET: RequestHandler = async ({ request }) => {
	if (!isAuthorized(request.headers.get('authorization'))) {
		error(401, 'Unauthorized');
	}

	// What each step did, recorded in `cron_run` for admin Monitoring.
	const runId = await startCronRun(NIGHTLY_JOB);
	const summary: Record<string, unknown> = {};

	// File and database retention are independent: an S3 failure must not skip
	// the database cleanup (data retention is a privacy promise), so it is caught
	// here and reported in the response status after the rest has run.
	let fileCleanupError: unknown = null;
	try {
		await deleteExpiredFiles();
	} catch (e) {
		fileCleanupError = e;
		summary.fileCleanupError = describeCronError(e);
		console.error('Cron: File cleanup failed.', e);
	}

	// Audit log: record expiries before the expired rows are deleted below, then
	// drop events past their plan's retention. Like the file cleanup, a failure
	// here must not skip the secret deletion that follows.
	let auditError: unknown = null;
	try {
		const expiryEvents = await recordExpiryEvents();
		console.log(
			`Cron: Recorded ${expiryEvents.secrets} secret and ${expiryEvents.secretRequests} secret request expiry events.`
		);
		const deletedAuditEvents = await deleteExpiredAuditEvents();
		summary.deletedAuditEvents = deletedAuditEvents;
		console.log(`Cron: Deleted ${deletedAuditEvents} audit events past retention.`);
	} catch (e) {
		auditError = e;
		summary.auditError = describeCronError(e);
		console.error('Cron: Audit log maintenance failed.', e);
	}

	// Delete secrets that have been retrieved older than 7 days
	const deleteRetrievedSecretsBeforeDate = subtractDays(new Date(), 7);
	const deleteExpiredSecretsBeforeDate = subtractDays(new Date(), 7);

	const deletedSecrets = await db
		.delete(secretSchema)
		.where(
			or(
				lte(secretSchema.retrievedAt, deleteRetrievedSecretsBeforeDate),
				lte(secretSchema.expiresAt, deleteExpiredSecretsBeforeDate) // Expired secrets
			)
		)
		.returning({ id: secretSchema.id });

	summary.deletedSecrets = deletedSecrets.length;
	console.log(`Cron: Deleted ${deletedSecrets.length} entries from the Secrets database.`);

	// Delete secret requests older than the retention period (unanswered or responded)
	const deleteRequestsBeforeDate = subtractDays(
		new Date(),
		SECRET_REQUEST_RETENTION_PERIOD_IN_DAYS
	);

	const deletedSecretRequests = await db
		.delete(secretRequest)
		.where(
			or(
				and(
					lte(secretRequest.expiresAt, deleteRequestsBeforeDate),
					isNull(secretRequest.respondedAt)
				),
				lte(secretRequest.respondedAt, deleteRequestsBeforeDate)
			)
		)
		.returning({ id: secretRequest.id });

	summary.deletedSecretRequests = deletedSecretRequests.length;
	console.log(
		`Cron: Deleted ${deletedSecretRequests.length} entries from the Secret Requests database.`
	);

	// Delete email verification requests if expired
	const deletedEmailVerificationRequests = await db
		.delete(emailVerificationRequest)
		.where(
			lte(emailVerificationRequest.expiresAt, new Date()) // Expired requests
		)
		.returning({ id: emailVerificationRequest.id });

	console.log(
		`Cron: Deleted ${deletedEmailVerificationRequests.length} entries from the Email Verification Requests database.`
	);

	// Delete revoked API keys, expired ones once their owners had a month to see them
	// expired on the API keys page, and personal keys whose owner is gone (unusable, and
	// no page lists them).
	const deletedRevokedRows = await db
		.delete(apiKey)
		.where(
			or(
				eq(apiKey.revoked, true),
				and(isNull(apiKey.userId), isNull(apiKey.organizationId)),
				lte(apiKey.expiresAt, new Date(Date.now() - API_KEY_EXPIRED_RETENTION_IN_DAYS * 86_400_000))
			)
		)
		.returning({ id: apiKey.id });

	console.log(`Cron: Deleted ${deletedRevokedRows.length} entries from the api keys database.`);

	// Delete expired rate-limit entries
	const deletedRateLimitEntries = await db
		.delete(rateLimit)
		.where(lte(rateLimit.expiresAt, new Date()))
		.returning({ hash: rateLimit.hash });

	console.log(
		`Cron: Deleted ${deletedRateLimitEntries.length} expired entries from the rate limit database.`
	);

	// Sign-in days for "active users" on the admin Stats page, past their retention.
	summary.deletedActiveDays = await deleteExpiredActiveDays();

	// Expired OAuth codes and tokens of MCP connectors (chat apps that signed in).
	await purgeExpiredOAuthRows();

	// CRM: push every user's current state to Brevo. Fills it on the first run and
	// repairs what the live syncs missed. Last, so a slow CRM can't hold up cleanup.
	let crmError: unknown = null;
	try {
		const contacts = await syncAllContacts();
		summary.crmContacts = contacts;
		console.log(`Cron: Sent ${contacts} contacts to the CRM.`);
	} catch (e) {
		crmError = e;
		summary.crmError = describeCronError(e);
		console.error('Cron: CRM sync failed.', e);
	}

	const failed = Boolean(fileCleanupError || auditError || crmError);
	await finishCronRun(runId, { failed, summary });
	// Only a clean run pings, so a partial failure also shows the monitor as down.
	if (!failed) await sendHeartbeat();
	return json({ success: !failed }, { status: failed ? 500 : 200 });
};
