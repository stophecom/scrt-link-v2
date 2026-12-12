import { eq, sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, TierOptions } from '#lib/data/enums.ts';
import {
	deleteExpiredAuditEvents,
	eraseAuditIpData,
	getMemberAuditOrganizationId,
	recordAuditEvent,
	recordExpiryEvents,
	resolveAuditOrganizationId
} from '#lib/server/audit.ts';
import { csvField, listAuditEvents } from '#lib/server/audit-log.ts';
import { db } from '#lib/server/db/index.ts';
import { auditEvent } from '#lib/server/db/schema.ts';
import {
	createOrganization,
	createSecret,
	createUser,
	createWhiteLabelSite
} from '#test/integration/factories.ts';

const DAY = 24 * 3600 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

const eventsOf = (organizationId: string) =>
	db.select().from(auditEvent).where(eq(auditEvent.organizationId, organizationId));

const context = {
	country: 'CH',
	client: 'Chrome on macOS',
	ipAddress: '203.0.113.7',
	userAgent: 'Mozilla/5.0 (Macintosh) Chrome/140'
};

describe('audit attribution', () => {
	test("a member's activity belongs to the org whose plan lifts them above their own", async () => {
		const member = await createUser({ subscriptionTier: TierOptions.CONFIDENTIAL });
		const org = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }], {
			subscriptionTier: TierOptions.SECRET_SERVICE
		});

		expect(await getMemberAuditOrganizationId(member.id, member.subscriptionTier)).toBe(org.id);
	});

	test('activity under an equal or better personal plan is personal: no org', async () => {
		const member = await createUser({ subscriptionTier: TierOptions.SECRET });
		await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }], {
			// Confers Secret to members: no better than their own plan.
			subscriptionTier: TierOptions.SECRET_SERVICE
		});

		expect(await getMemberAuditOrganizationId(member.id, member.subscriptionTier)).toBeNull();
	});

	test('an org without a plan confers nothing', async () => {
		const member = await createUser();
		await createOrganization([{ userId: member.id, role: MembershipRole.OWNER }]);

		expect(await getMemberAuditOrganizationId(member.id, member.subscriptionTier)).toBeNull();
	});

	test('an org API key and an org white-label site win over the member rule', async () => {
		const user = await createUser();
		const keyOrg = await createOrganization([]);
		const siteOrg = await createOrganization([]);
		const site = await createWhiteLabelSite({ organizationId: siteOrg.id });

		expect(
			await resolveAuditOrganizationId({ userId: user.id, apiKeyOrganizationId: keyOrg.id })
		).toBe(keyOrg.id);
		expect(await resolveAuditOrganizationId({ userId: null, whiteLabelSite: site })).toBe(
			siteOrg.id
		);
	});

	test("a personal white-label site attributes nothing, whatever the user's orgs", async () => {
		const user = await createUser();
		await createOrganization([{ userId: user.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});
		const site = await createWhiteLabelSite({ userId: user.id });

		expect(
			await resolveAuditOrganizationId({
				userId: user.id,
				personalTier: user.subscriptionTier,
				whiteLabelSite: site
			})
		).toBeNull();
	});
});

describe('audit recording: IP logging', () => {
	test('IP address and user agent are dropped unless the org opted in', async () => {
		const off = await createOrganization([]);
		const on = await createOrganization([], { auditIpLogging: true });

		for (const org of [off, on]) {
			await recordAuditEvent({
				organizationId: org.id,
				action: AuditAction.SECRET_VIEWED,
				actor: { type: 'anonymous' },
				context
			});
		}

		const [offRow] = await eventsOf(off.id);
		expect(offRow).toMatchObject({ country: 'CH', client: 'Chrome on macOS' });
		expect(offRow.ipAddress).toBeNull();
		expect(offRow.userAgent).toBeNull();

		const [onRow] = await eventsOf(on.id);
		expect(onRow).toMatchObject({ ipAddress: context.ipAddress, userAgent: context.userAgent });
	});

	test("erasing removes stored IPs from that org's events only", async () => {
		const a = await createOrganization([], { auditIpLogging: true });
		const b = await createOrganization([], { auditIpLogging: true });
		for (const org of [a, b]) {
			await recordAuditEvent({
				organizationId: org.id,
				action: AuditAction.MEMBER_SIGNED_IN,
				actor: { type: 'system' },
				context
			});
		}

		await eraseAuditIpData(a.id);

		const [aRow] = await eventsOf(a.id);
		expect(aRow).toMatchObject({ ipAddress: null, userAgent: null, country: 'CH' });
		expect((await eventsOf(b.id))[0].ipAddress).toBe(context.ipAddress);
	});
});

describe('audit scheduled jobs', () => {
	test('expiry events are recorded once, at expiry, for unread org secrets only', async () => {
		const org = await createOrganization([]);
		const expiresAt = daysAgo(1);
		const expired = await createSecret({ organizationId: org.id, expiresAt });
		await createSecret({ organizationId: org.id, expiresAt, retrievedAt: daysAgo(2) });
		await createSecret({ organizationId: org.id }); // still live
		await createSecret({ expiresAt }); // personal

		await recordExpiryEvents();
		await recordExpiryEvents();

		const events = await eventsOf(org.id);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			action: AuditAction.SECRET_EXPIRED,
			actorType: 'system',
			targetId: expired.receiptId
		});
		expect(events[0].occurredAt.getTime()).toBe(expiresAt.getTime());
	});

	test("events past the plan's retention are deleted", async () => {
		const service = await createOrganization([], { subscriptionTier: TierOptions.SECRET_SERVICE });
		const topService = await createOrganization([], {
			subscriptionTier: TierOptions.TOP_SECRET_SERVICE
		});

		const record = (organizationId: string, days: number) =>
			recordAuditEvent({
				organizationId,
				action: AuditAction.SECRET_CREATED,
				actor: { type: 'system' },
				occurredAt: daysAgo(days)
			});
		await record(service.id, 89);
		await record(service.id, 91);
		await record(topService.id, 91);
		await record(topService.id, 366);

		await deleteExpiredAuditEvents();

		expect((await eventsOf(service.id)).map((e) => e.occurredAt < daysAgo(90))).toEqual([false]);
		expect(await eventsOf(topService.id)).toHaveLength(1);
	});
});

describe('audit paging', () => {
	test('events within the same millisecond are all paged through', async () => {
		const org = await createOrganization([]);
		// Postgres keeps microseconds; three events inside one millisecond.
		for (const micros of ['100', '400', '700']) {
			await db.execute(sql`
				INSERT INTO ${auditEvent} (organization_id, occurred_at, action, actor_type, target_id)
				VALUES (${org.id}, ${`2026-01-01 10:00:00.123${micros}+00`}::timestamptz, 'secret.created', 'system', ${micros})
			`);
		}

		const seen: (string | null)[] = [];
		let cursor: string | null = null;
		do {
			const page = await listAuditEvents(org.id, { from: new Date(0) }, { limit: 1, cursor });
			seen.push(...page.events.map((e) => e.targetId));
			cursor = page.nextCursor;
		} while (cursor && seen.length < 10);

		expect(seen).toEqual(['700', '400', '100']);
	});
});

describe('csvField', () => {
	test.each([
		['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
		['+1', "'+1"],
		['-2', "'-2"],
		['@SUM(A1)', "'@SUM(A1)"],
		['plain@example.com', 'plain@example.com'],
		['a,b', '"a,b"'],
		[null, '']
	])('%s → %s', (input, expected) => {
		expect(csvField(input)).toBe(expected);
	});
});
