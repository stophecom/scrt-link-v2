import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { apiKey, emailVerificationRequest, secret as secretTable } from '#lib/server/db/schema.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import { createOrganization, createSecret, createUser } from '#test/integration/factories.ts';

// One listing page per entry; `undefined` Contents is what S3 returns for an
// empty bucket (or an empty page).
const s3 = vi.hoisted(() => ({
	pages: [] as { Contents?: { Key: string; LastModified: Date }[] }[],
	listError: null as Error | null,
	send: vi.fn(async () => ({}))
}));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => ({
	...(await importOriginal<typeof import('@aws-sdk/client-s3')>()),
	paginateListObjectsV2: async function* () {
		if (s3.listError) throw s3.listError;
		yield* s3.pages;
	}
}));
vi.mock('#lib/s3.ts', () => ({ s3Client: { send: s3.send } }));

// Set to make the audit-log steps of the job fail.
const audit = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock('#lib/server/audit.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/audit.ts')>();
	const failable =
		<Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>) =>
		(...args: Args) => {
			if (audit.error) throw audit.error;
			return fn(...args);
		};
	return {
		...actual,
		recordExpiryEvents: failable(actual.recordExpiryEvents),
		deleteExpiredAuditEvents: failable(actual.deleteExpiredAuditEvents)
	};
});

// Set to make the nightly CRM sync fail.
const crm = vi.hoisted(() => ({ error: null as Error | null, sync: vi.fn() }));
vi.mock('#lib/server/crm.ts', () => ({
	syncAllContacts: crm.sync.mockImplementation(async () => {
		if (crm.error) throw crm.error;
		return 0;
	})
}));

// The heartbeat ping (CRON_HEARTBEAT_URL in .env.test) is the job's only fetch.
const heartbeat = vi.hoisted(() => ({
	fetch: vi.fn<typeof fetch>(async () => new Response('ok'))
}));
vi.stubGlobal('fetch', heartbeat.fetch);

const { GET } = await import('./+server');

const CRON_SECRET = 'test-cron-secret'; // .env.test
const DAY = 24 * 3600 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

const runCron = (authorization?: string) =>
	orHttpError(invoke(GET, { headers: authorization ? { authorization } : {} }));

const secretExists = async (secretIdHash: string) =>
	(await db.select().from(secretTable).where(eq(secretTable.secretIdHash, secretIdHash))).length ===
	1;

beforeEach(() => {
	s3.pages = [];
	s3.listError = null;
	s3.send.mockClear();
	audit.error = null;
	crm.error = null;
	crm.sync.mockClear();
	heartbeat.fetch.mockReset().mockResolvedValue(new Response('ok'));
});

describe('GET /api/v1/cron: authorization', () => {
	test.each([
		['no header', undefined],
		['wrong secret', 'Bearer nope'],
		['empty bearer', 'Bearer '],
		['secret without scheme', CRON_SECRET]
	])('rejects %s', async (_, header) => {
		const stale = await createSecret({ expiresAt: daysAgo(30) });

		const response = await runCron(header);

		expect(response).toMatchObject({ status: 401 });
		expect(await secretExists(stale.secretIdHash)).toBe(true);
	});
});

describe('GET /api/v1/cron: retention', () => {
	test('deletes stale database rows even when the bucket is empty', async () => {
		s3.pages = [{ Contents: undefined }];
		const stale = await createSecret({ expiresAt: daysAgo(8) });

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect(response).toBeInstanceOf(Response);
		expect(await secretExists(stale.secretIdHash)).toBe(false);
	});

	test('still cleans the database when listing S3 fails, but reports the failure', async () => {
		s3.listError = new Error('S3 unavailable');
		const stale = await createSecret({ expiresAt: daysAgo(8) });

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect(await secretExists(stale.secretIdHash)).toBe(false);
		expect(response).toBeInstanceOf(Response);
		expect((response as Response).status).toBe(500);
	});

	test('syncs all CRM contacts; a CRM failure still cleans the database but is reported', async () => {
		crm.error = new Error('Brevo is down');
		const stale = await createSecret({ expiresAt: daysAgo(8) });

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect(crm.sync).toHaveBeenCalledTimes(1);
		expect(await secretExists(stale.secretIdHash)).toBe(false);
		expect((response as Response).status).toBe(500);
	});

	test('still cleans the database when the audit log steps fail, but reports the failure', async () => {
		audit.error = new Error('audit_event locked');
		const stale = await createSecret({ expiresAt: daysAgo(8) });

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect(await secretExists(stale.secretIdHash)).toBe(false);
		expect(response).toBeInstanceOf(Response);
		expect((response as Response).status).toBe(500);
	});

	test('keeps secrets inside the 7-day grace period and deletes older ones', async () => {
		const active = await createSecret();
		const recentlyRetrieved = await createSecret({ retrievedAt: daysAgo(6) });
		const recentlyExpired = await createSecret({ expiresAt: daysAgo(6) });
		const oldRetrieved = await createSecret({ retrievedAt: daysAgo(8) });
		const oldExpired = await createSecret({ expiresAt: daysAgo(8) });

		await runCron(`Bearer ${CRON_SECRET}`);

		expect(await secretExists(active.secretIdHash)).toBe(true);
		expect(await secretExists(recentlyRetrieved.secretIdHash)).toBe(true);
		expect(await secretExists(recentlyExpired.secretIdHash)).toBe(true);
		expect(await secretExists(oldRetrieved.secretIdHash)).toBe(false);
		expect(await secretExists(oldExpired.secretIdHash)).toBe(false);
	});

	test('deletes expired OTPs, revoked, orphaned and long-expired API keys only', async () => {
		const owner = await createUser();
		const org = await createOrganization([]);
		await db.insert(emailVerificationRequest).values([
			{ email: 'old@example.test', codeHash: 'x', expiresAt: daysAgo(1) },
			{ email: 'live@example.test', codeHash: 'x', expiresAt: new Date(Date.now() + DAY) }
		]);
		await db.insert(apiKey).values([
			{ key: 'ak_revoked', description: 'r', revoked: true, userId: owner.id },
			{ key: 'ak_live', description: 'l', revoked: false, userId: owner.id },
			{ key: 'ak_long_expired', description: 'e', userId: owner.id, expiresAt: daysAgo(31) },
			{ key: 'ak_just_expired', description: 'j', userId: owner.id, expiresAt: daysAgo(1) },
			// A personal key whose owner is gone: unusable, nothing lists it.
			{ key: 'ak_orphan', description: 'o', userId: null, organizationId: null },
			// An organization key whose creator deleted their account keeps working.
			{ key: 'ak_org_no_creator', description: 'c', userId: null, organizationId: org.id }
		]);

		await runCron(`Bearer ${CRON_SECRET}`);

		const otps = await db.select().from(emailVerificationRequest);
		expect(otps.map((o) => o.email)).toEqual(['live@example.test']);
		const keys = await db.select().from(apiKey);
		expect(keys.map((k) => k.key).sort()).toEqual([
			'ak_just_expired',
			'ak_live',
			'ak_org_no_creator'
		]);
	});

	test('deletes only S3 objects older than the retention period', async () => {
		s3.pages = [
			{
				Contents: [
					{ Key: 'old-chunk', LastModified: daysAgo(31) },
					{ Key: 'fresh-chunk', LastModified: daysAgo(1) }
				]
			}
		];

		await runCron(`Bearer ${CRON_SECRET}`);

		const deletedKeys = s3.send.mock.calls.map(
			(call) => (call as unknown as [{ input: { Key: string } }])[0].input.Key
		);
		expect(deletedKeys).toEqual(['old-chunk']);
	});
});

describe('GET /api/v1/cron: heartbeat', () => {
	test('pings the heartbeat URL after a clean run', async () => {
		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect((response as Response).status).toBe(200);
		expect(heartbeat.fetch).toHaveBeenCalledTimes(1);
		expect(heartbeat.fetch.mock.calls[0][0]).toBe('https://heartbeat.invalid/test');
	});

	test('does not ping when a step failed, so the monitor goes down', async () => {
		crm.error = new Error('Brevo is down');

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect((response as Response).status).toBe(500);
		expect(heartbeat.fetch).not.toHaveBeenCalled();
	});

	test('does not ping for an unauthorized call', async () => {
		await runCron('Bearer nope');

		expect(heartbeat.fetch).not.toHaveBeenCalled();
	});

	test('a failed ping does not fail the run', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		heartbeat.fetch.mockRejectedValue(new Error('network down'));

		const response = await runCron(`Bearer ${CRON_SECRET}`);

		expect((response as Response).status).toBe(200);
	});
});
