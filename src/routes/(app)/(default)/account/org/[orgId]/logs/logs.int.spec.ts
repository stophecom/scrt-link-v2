import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import { recordAuditEvent } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { auditEvent, organization } from '#lib/server/db/schema.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite,
	sessionUser
} from '#test/integration/factories.ts';

const { actions } = await import('./+page.server');
const { GET: exportLog } = await import('./export/+server');

const orgWith = async (tier: TierOptions | null = TierOptions.SECRET_SERVICE) => {
	const owner = await createUser();
	const admin = await createUser();
	const org = await createOrganization(
		[
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: admin.id, role: MembershipRole.ADMIN }
		],
		{ subscriptionTier: tier }
	);
	return { owner, admin, org };
};

const setIpLogging = (user: Awaited<ReturnType<typeof createUser>>, orgId: string, on: boolean) =>
	invoke(actions.setIpLogging, {
		form: { enabled: String(on) },
		params: { orgId },
		locals: { user: sessionUser(user) },
		headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/140', 'x-vercel-ip-country': 'CH' }
	});

const ipLogging = async (orgId: string) =>
	(await db.select().from(organization).where(eq(organization.id, orgId)))[0].auditIpLogging;

const actionsOf = async (orgId: string) =>
	(await db.select().from(auditEvent).where(eq(auditEvent.organizationId, orgId))).map(
		(e) => e.action
	);

describe('activity log: IP logging setting', () => {
	test('is off for a new organization', async () => {
		const { org } = await orgWith();
		expect(org.auditIpLogging).toBe(false);
	});

	test('only an owner can change it', async () => {
		const { admin, org } = await orgWith();

		const result = await setIpLogging(admin, org.id, true);

		expect(result).toMatchObject({ status: 403 });
		expect(await ipLogging(org.id)).toBe(false);
		expect(await actionsOf(org.id)).toEqual([]);
	});

	test('turning it off erases collected IPs and both changes are logged', async () => {
		const { owner, org } = await orgWith();

		await setIpLogging(owner, org.id, true);
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_VIEWED,
			actor: { type: 'anonymous' },
			context: { country: 'CH', client: null, ipAddress: '203.0.113.7', userAgent: 'UA' }
		});
		await setIpLogging(owner, org.id, false);

		expect(await ipLogging(org.id)).toBe(false);
		const rows = await db.select().from(auditEvent).where(eq(auditEvent.organizationId, org.id));
		expect(rows.every((row) => row.ipAddress === null && row.userAgent === null)).toBe(true);
		expect((await actionsOf(org.id)).sort()).toEqual(
			[
				AuditAction.ORGANIZATION_IP_LOGGING_DISABLED,
				AuditAction.ORGANIZATION_IP_LOGGING_ENABLED,
				AuditAction.SECRET_VIEWED
			].sort()
		);
	});
});

describe('activity log: export', () => {
	const download = (user: Awaited<ReturnType<typeof createUser>>, orgId: string, query = '') =>
		orHttpError(
			invoke(exportLog, {
				url: `http://localhost:5173/account/org/${orgId}/logs/export${query}`,
				params: { orgId },
				locals: { user: sessionUser(user) }
			})
		);

	test('admins and plans without an audit log are refused', async () => {
		const { admin, org } = await orgWith();
		expect(await download(admin, org.id)).toMatchObject({ status: 403 });

		const { owner, org: unpaid } = await orgWith(null);
		expect(await download(owner, unpaid.id)).toMatchObject({ status: 403 });
	});

	test('owners get CSV with formula-guarded values, newest first', async () => {
		const { owner, org } = await orgWith();
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_CREATED,
			actor: { type: 'user', userId: owner.id, email: owner.email },
			target: { type: 'secret', id: 'r1', label: '=cmd()' },
			occurredAt: new Date(Date.now() - 1000)
		});
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_VIEWED,
			actor: { type: 'anonymous' },
			target: { type: 'secret', id: 'r1' }
		});

		const response = (await download(owner, org.id)) as Response;
		const lines = (await response.text()).trim().split('\n');

		expect(response.headers.get('content-type')).toContain('text/csv');
		expect(response.headers.get('content-disposition')).toMatch(/audit-log-\d{4}-\d{2}-\d{2}\.csv/);
		expect(lines).toHaveLength(3);
		expect(lines[1]).toContain(AuditAction.SECRET_VIEWED);
		expect(lines[2]).toContain("'=cmd()");
	});

	test('filters apply to the export', async () => {
		const { owner, org } = await orgWith();
		for (const action of [AuditAction.SECRET_CREATED, AuditAction.MEMBER_SIGNED_IN]) {
			await recordAuditEvent({ organizationId: org.id, action, actor: { type: 'system' } });
		}

		const response = (await download(owner, org.id, '?format=jsonl&category=member')) as Response;
		const lines = (await response.text())
			.trim()
			.split('\n')
			.map((l) => JSON.parse(l));

		expect(lines.map((l) => l.action)).toEqual([AuditAction.MEMBER_SIGNED_IN]);
	});

	test('the site filter splits main-site and white-label events', async () => {
		const { owner, org } = await orgWith();
		const site = await createWhiteLabelSite({ organizationId: org.id });
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_CREATED,
			actor: { type: 'anonymous' },
			target: { type: 'secret', id: 'on-main' }
		});
		await recordAuditEvent({
			organizationId: org.id,
			action: AuditAction.SECRET_CREATED,
			actor: { type: 'anonymous' },
			target: { type: 'secret', id: 'on-white-label' },
			whiteLabelSiteId: site.id
		});

		const targets = async (filter: string) =>
			(await ((await download(owner, org.id, `?format=jsonl&site=${filter}`)) as Response).text())
				.trim()
				.split('\n')
				.map((l) => JSON.parse(l))
				.map((l) => [l.target.id, l.whiteLabelSiteId]);

		expect(await targets('main')).toEqual([['on-main', null]]);
		expect(await targets('white_label')).toEqual([['on-white-label', site.id]]);
		expect(await targets('bogus')).toHaveLength(2);
	});
});
