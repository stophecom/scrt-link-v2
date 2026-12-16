// Integration tests for the /admin area: the admin check in every load and
// action (they run without the hooks here, so without the -guard.ts), user and
// organization search, role changes (confirmed with the admin's TOTP code) with
// their audit trail, and the dashboards. Real Postgres.

import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, Role, TierOptions } from '#lib/data/enums.ts';
import { UsageMetric } from '#lib/data/usage.ts';
import type { searchOrganizations, searchUsers } from '#lib/server/admin.ts';
import { getAdoption } from '#lib/server/admin-stats.ts';
import { db } from '#lib/server/db/index.ts';
import {
	apiKey,
	auditEvent,
	cronRun,
	user,
	userActiveDay,
	userMfa
} from '#lib/server/db/schema.ts';
import { generateHOTP } from '#lib/server/totp.ts';
import { invoke, loaded, orHttpError } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite,
	sessionUser
} from '#test/integration/factories.ts';

// Monitoring checks the real services: stand-ins answer instead.
vi.mock('#lib/s3.ts', () => ({ s3Client: { send: vi.fn(async () => ({})) } }));
vi.mock('#lib/server/stripe.ts', () => ({
	default: { events: { list: vi.fn(async () => ({ data: [{ created: 1_800_000_000 }] })) } }
}));

const overview = await import('./+page.server');
const users = await import('./users/+page.server');
const userDetail = await import('./users/[userId]/+page.server');
const organizations = await import('./organizations/+page.server');
const organizationDetail = await import('./organizations/[orgId]/+page.server');
const stats = await import('./stats/+page.server');
const marketing = await import('./marketing/+page.server');
const monitoring = await import('./monitoring/+page.server');
const emailPreviews = await import('./email-previews/+page.server');
const oldAdmin = await import('../account/admin/[...path]/+server');
const mfa = await import('#lib/server/mfa.ts');
const { recordUsage, tryRecordActiveDay } = await import('#lib/server/usage.ts');

const signedIn = async (role: Role = Role.USER, overrides: Parameters<typeof createUser>[0] = {}) =>
	sessionUser(await createUser({ role, ...overrides }));

type UserList = Awaited<ReturnType<typeof searchUsers>> & {
	filters: { query: string; role: string };
};

const listUsers = async (search: string, viewer: Awaited<ReturnType<typeof signedIn>>) =>
	(await invoke(users.load, {
		url: `https://scrt.link/admin/users${search}`,
		locals: { user: viewer }
	})) as UserList;

/**
 * Runs a dashboard load a second from now. The dashboards end their period at
 * `new Date()` (Node's clock, whole milliseconds, exclusive), while the rows a test
 * just inserted carry the database's `now()` (its clock, microseconds). On a fast
 * runner a row can land in the same millisecond as the load, on or after the end,
 * and go uncounted.
 */
const loadLater = async <T>(load: () => T | Promise<T>, offset = 1000): Promise<T> => {
	vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + offset });
	try {
		return await load();
	} finally {
		vi.useRealTimers();
	}
};

/** Turns on two-factor authentication for a user; returns their TOTP secret. */
const enableMfa = async (userId: string, email: string) => {
	await mfa.startMfaSetup(userId, email);
	const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, userId));
	const secret = await mfa.decryptTotpSecret(userId, row.encryptedSecret);
	// Confirm with the previous step's code, so the current one is still unused.
	await mfa.confirmMfaSetup(userId, totpCode(secret, -1));
	return secret;
};

const totpCode = (secret: Uint8Array, offset = 0) =>
	generateHOTP(secret, mfa.currentTotpCounter() + offset, 6);

/** A signed-in admin with two-factor authentication on, and their current code. */
const signedInAdmin = async () => {
	const admin = await signedIn(Role.ADMIN);
	const secret = await enableMfa(admin.id, admin.email);
	return Object.assign(admin, { code: () => totpCode(secret) });
};

const setRole = (
	viewer: Awaited<ReturnType<typeof signedIn>> & { code?: () => string },
	targetUserId: string,
	role: string,
	code = viewer.code?.() ?? ''
) =>
	invoke(userDetail.actions.setRole, {
		form: { role, code },
		params: { userId: targetUserId },
		locals: { user: viewer }
	});

const roleOf = async (userId: string) =>
	(await db.select({ role: user.role }).from(user).where(eq(user.id, userId)))[0].role;

const adminEvents = () =>
	db.select().from(auditEvent).where(eq(auditEvent.action, AuditAction.ADMIN_USER_ROLE_CHANGED));

// --- Access ---

describe('admin access', () => {
	const handlers = {
		'overview load': (locals: App.Locals) => invoke(overview.load, { locals }),
		'stats load': (locals: App.Locals) => invoke(stats.load, { locals }),
		'marketing load': (locals: App.Locals) => invoke(marketing.load, { locals }),
		'monitoring load': (locals: App.Locals) => invoke(monitoring.load, { locals }),
		'organizations load': (locals: App.Locals) => invoke(organizations.load, { locals }),
		'organization detail load': (locals: App.Locals) =>
			invoke(organizationDetail.load, { params: { orgId: crypto.randomUUID() }, locals }),
		'users load': (locals: App.Locals) => invoke(users.load, { locals }),
		'email previews load': (locals: App.Locals) => invoke(emailPreviews.load, { locals }),
		'email previews send': (locals: App.Locals) =>
			invoke(emailPreviews.actions.send, {
				form: { name: 'x', to: 'someone@example.test' },
				locals
			})
	};

	test.each(Object.keys(handlers))('%s answers 404 to signed-out visitors', async (name) => {
		const result = await orHttpError(
			handlers[name as keyof typeof handlers]({ user: null, session: null } as App.Locals)
		);
		expect(result).toMatchObject({ status: 404 });
	});

	test.each(Object.keys(handlers))('%s answers 404 to normal users', async (name) => {
		const viewer = await signedIn();
		const result = await orHttpError(
			handlers[name as keyof typeof handlers]({ user: viewer } as App.Locals)
		);
		expect(result).toMatchObject({ status: 404 });
	});

	// Every server module under /admin, found by file name: a new page that forgets
	// `requireAdmin` fails here without anyone adding it to a list.
	type ServerModule = {
		load?: (event: never) => unknown;
		actions?: Record<string, (event: never) => unknown>;
		GET?: (event: never) => unknown;
	};
	const serverModules = import.meta.glob<ServerModule>([
		'./**/+page.server.ts',
		'./**/+layout.server.ts',
		'./**/+server.ts'
	]);
	const handlersOf = (module: ServerModule) => [
		...(module.load ? [['load', module.load] as const] : []),
		...(module.GET ? [['GET', module.GET] as const] : []),
		...Object.entries(module.actions ?? {})
	];

	test.each(Object.keys(serverModules))(
		'every handler in %s refuses normal users',
		async (path) => {
			const viewer = await signedIn();
			const handlers = handlersOf(await serverModules[path]());
			expect(handlers.length).toBeGreaterThan(0);

			for (const [name, handler] of handlers) {
				const result = await orHttpError(
					(async () =>
						invoke(handler as (event: unknown) => unknown, {
							form: { role: Role.ADMIN, code: '123456' },
							params: { userId: viewer.id, orgId: crypto.randomUUID() },
							locals: { user: viewer }
						}))()
				);
				expect(result, `${path} ${name}`).toMatchObject({ status: 404 });
			}
			expect(await roleOf(viewer.id)).toBe(Role.USER);
		}
	);

	test('user detail load and the role action answer 404 to normal users', async () => {
		const viewer = await signedIn();
		const target = await createUser();

		await expect(
			orHttpError(
				invoke(userDetail.load, { params: { userId: target.id }, locals: { user: viewer } })
			)
		).resolves.toMatchObject({ status: 404 });
		await expect(orHttpError(setRole(viewer, viewer.id, Role.ADMIN))).resolves.toMatchObject({
			status: 404
		});
		expect(await roleOf(viewer.id)).toBe(Role.USER);
	});

	test('an admin gets the overview', async () => {
		const admin = await signedIn(Role.ADMIN);
		const data = await loadLater(() => invoke(overview.load, { locals: { user: admin } }));
		expect(data).toMatchObject({
			totals: { users: 1 },
			kpis: expect.arrayContaining([expect.objectContaining({ key: 'signups', value: 1 })])
		});
	});
});

describe('old /account/admin paths', () => {
	test.each([
		['', '', '/admin'],
		['email-previews', '', '/admin/email-previews'],
		['users', '?q=foo', '/admin/users?q=foo']
	])('/account/admin/%s%s redirects to %s', async (path, search, location) => {
		try {
			await invoke(oldAdmin.GET, {
				url: `https://scrt.link/account/admin/${path}${search}`,
				params: { path }
			});
			expect.unreachable('should redirect');
		} catch (e) {
			expect(isRedirect(e)).toBe(true);
			expect(e).toMatchObject({ status: 308, location });
		}
	});

	test('/account/admin/users/<id> redirects to the user page', async () => {
		const id = crypto.randomUUID();
		try {
			await invoke(oldAdmin.GET, {
				url: `https://scrt.link/account/admin/users/${id}`,
				params: { path: `users/${id}` }
			});
			expect.unreachable('should redirect');
		} catch (e) {
			expect(e).toMatchObject({ status: 308, location: `/admin/users/${id}` });
		}
	});

	// SvelteKit decodes params, so `/account/admin/..%2F%2Fevil.com` arrives as
	// `..//evil.com`; `/admin/..//evil.com` normalizes to the off-site `//evil.com`.
	// SvelteKit refuses external redirects (a 500); unknown paths should be a 404.
	test.each(['..//evil.com', '../..//evil.com', 'users/..//evil.com', '/evil.com', 'users\\evil'])(
		'refuses %s instead of redirecting',
		async (path) => {
			// The handler is synchronous, so it throws before orHttpError could catch a rejection.
			const result = await orHttpError(
				(async () =>
					invoke(oldAdmin.GET, { url: 'https://scrt.link/account/admin/x', params: { path } }))()
			);
			expect(result).toMatchObject({ status: 404 });
		}
	);
});

// --- User search ---

describe('user search', () => {
	test('finds users by part of their email or name, case-insensitively', async () => {
		const admin = await signedIn(Role.ADMIN);
		const byEmail = await createUser({ email: 'Ada.Lovelace@example.test' });
		const byName = await createUser({ name: 'Grace LOVELACE Hopper' });
		await createUser({ email: 'someone-else@example.test', name: 'Alan' });

		const data = await listUsers('?q=lovelace', admin);

		expect(data.users.map((row) => row.id).sort()).toEqual([byEmail.id, byName.id].sort());
		expect(data.total).toBe(2);
	});

	test('treats % and _ as plain text', async () => {
		const admin = await signedIn(Role.ADMIN);
		const literal = await createUser({ email: 'under_score@example.test' });
		await createUser({ email: 'underxscore@example.test' });

		const underscore = await listUsers('?q=under_score', admin);
		const percent = await listUsers('?q=%25', admin);

		expect(underscore.users.map((row) => row.id)).toEqual([literal.id]);
		expect(percent.users).toEqual([]);
	});

	test('filters by role; a user without a role counts as a normal user', async () => {
		const admin = await signedIn(Role.ADMIN);
		const otherAdmin = await createUser({ role: Role.ADMIN });
		const normal = await createUser({ role: Role.USER });
		const legacy = await createUser({ role: null });

		const admins = await listUsers('?role=admin', admin);
		const normals = await listUsers('?role=user', admin);

		expect(admins.users.map((row) => row.id).sort()).toEqual([admin.id, otherAdmin.id].sort());
		expect(normals.users.map((row) => row.id).sort()).toEqual([normal.id, legacy.id].sort());
	});

	test('pages through the results, newest first', async () => {
		const admin = await signedIn(Role.ADMIN, { createdAt: new Date('2020-01-01') });
		const created = [];
		for (let i = 0; i < 27; i++) {
			created.push(await createUser({ createdAt: new Date(Date.UTC(2024, 0, 1 + i)) }));
		}
		const newestFirst = [...created].reverse().map((row) => row.id);

		const first = await listUsers('', admin);
		const second = await listUsers('?page=2', admin);
		const beyond = await listUsers('?page=99', admin);
		const invalid = await listUsers('?page=-3&role=nonsense', admin);

		expect(first).toMatchObject({ total: 28, page: 1, pageCount: 2 });
		expect(first.users.map((row) => row.id)).toEqual(newestFirst.slice(0, 25));
		expect(second.users.map((row) => row.id)).toEqual([...newestFirst.slice(25), admin.id]);
		expect(beyond.users).toEqual([]);
		expect(invalid).toMatchObject({ page: 1, total: 28, filters: { role: '' } });
	});
});

// --- User detail ---

describe('user detail', () => {
	test('shows the account and its memberships', async () => {
		const admin = await signedIn(Role.ADMIN);
		const target = await createUser({ name: 'Target' });
		const org = await createOrganization([{ userId: target.id, role: MembershipRole.OWNER }]);

		const data = await invoke(userDetail.load, {
			params: { userId: target.id },
			locals: { user: admin }
		});

		expect(data).toMatchObject({
			isSelf: false,
			detail: {
				id: target.id,
				email: target.email,
				hasPassword: false,
				memberships: [{ organizationId: org.id, role: MembershipRole.OWNER }]
			}
		});
	});

	test('answers 404 for an unknown or malformed id', async () => {
		const admin = await signedIn(Role.ADMIN);

		for (const userId of [crypto.randomUUID(), 'not-a-uuid']) {
			const result = await orHttpError(
				invoke(userDetail.load, { params: { userId }, locals: { user: admin } })
			);
			expect(result, userId).toMatchObject({ status: 404 });
		}
	});
});

// --- Role changes ---

describe('role changes', () => {
	test('an admin grants the admin role, and the change is audited', async () => {
		const admin = await signedInAdmin();
		const target = await createUser();

		const result = await setRole(admin, target.id, Role.ADMIN);

		expect(result).toEqual({ success: true, role: Role.ADMIN });
		expect(await roleOf(target.id)).toBe(Role.ADMIN);
		const [event] = await adminEvents();
		expect(event).toMatchObject({
			organizationId: null,
			actorType: 'user',
			actorUserId: admin.id,
			actorEmail: admin.email,
			targetType: 'user',
			targetId: target.id,
			targetLabel: target.email,
			ipAddress: null,
			metadata: { from: Role.USER, to: Role.ADMIN }
		});
	});

	test('an admin revokes another admin', async () => {
		const admin = await signedInAdmin();
		const other = await createUser({ role: Role.ADMIN });

		const result = await setRole(admin, other.id, Role.USER);

		expect(result).toEqual({ success: true, role: Role.USER });
		expect(await roleOf(other.id)).toBe(Role.USER);
		expect((await adminEvents())[0].metadata).toEqual({ from: Role.ADMIN, to: Role.USER });
	});

	test('an admin cannot remove their own admin role', async () => {
		const admin = await signedInAdmin();

		const result = await setRole(admin, admin.id, Role.USER);

		expect(result).toMatchObject({ status: 403 });
		expect(await roleOf(admin.id)).toBe(Role.ADMIN);
		expect(await adminEvents()).toEqual([]);
	});

	test('an admin demoted meanwhile can no longer change roles', async () => {
		// The session still says admin, the database no longer does.
		const stale = await signedInAdmin();
		await db.update(user).set({ role: Role.USER }).where(eq(user.id, stale.id));
		const target = await createUser();

		const result = await setRole(stale, target.id, Role.ADMIN);

		expect(result).toMatchObject({ status: 403 });
		expect(await roleOf(target.id)).toBe(Role.USER);
	});

	test('two admins revoking each other at once leave one admin', async () => {
		const a = await signedInAdmin();
		const b = await signedInAdmin();

		await Promise.all([setRole(a, b.id, Role.USER), setRole(b, a.id, Role.USER)]);

		const roles = [await roleOf(a.id), await roleOf(b.id)];
		expect(roles.filter((role) => role === Role.ADMIN)).toHaveLength(1);
		expect(await adminEvents()).toHaveLength(1);
	});

	test('setting the role a user already has records nothing', async () => {
		const admin = await signedInAdmin();
		const target = await createUser({ role: Role.USER });

		const result = await setRole(admin, target.id, Role.USER);

		expect(result).toEqual({ success: true, role: Role.USER });
		expect(await adminEvents()).toEqual([]);
	});

	test('rejects an unknown role or user', async () => {
		const admin = await signedInAdmin();
		const target = await createUser();

		expect(await setRole(admin, target.id, 'superuser')).toMatchObject({ status: 400 });
		expect(await setRole(admin, crypto.randomUUID(), Role.ADMIN)).toMatchObject({ status: 404 });
		expect(await roleOf(target.id)).toBe(Role.USER);
	});
});

describe("role changes need the admin's two-factor code", () => {
	test('without two-factor authentication an admin can change no roles', async () => {
		const admin = await signedIn(Role.ADMIN);
		const target = await createUser();

		const detail = await invoke(userDetail.load, {
			params: { userId: target.id },
			locals: { user: admin }
		});
		const result = await setRole(admin, target.id, Role.ADMIN, '123456');

		expect(detail).toMatchObject({ canChangeRoles: false });
		expect(result).toMatchObject({ status: 403 });
		expect(await roleOf(target.id)).toBe(Role.USER);
		expect(await adminEvents()).toEqual([]);
	});

	test('a missing or wrong code changes nothing', async () => {
		const admin = await signedInAdmin();
		const target = await createUser();

		expect(await setRole(admin, target.id, Role.ADMIN, '')).toMatchObject({ status: 400 });
		expect(await setRole(admin, target.id, Role.ADMIN, 'abcdef')).toMatchObject({ status: 400 });
		const wrong = admin.code() === '000000' ? '111111' : '000000';
		expect(await setRole(admin, target.id, Role.ADMIN, wrong)).toMatchObject({ status: 400 });

		expect(await roleOf(target.id)).toBe(Role.USER);
		expect(await adminEvents()).toEqual([]);
	});

	test('a code works once', async () => {
		const admin = await signedInAdmin();
		const first = await createUser();
		const second = await createUser();
		const code = admin.code();

		expect(await setRole(admin, first.id, Role.ADMIN, code)).toEqual({
			success: true,
			role: Role.ADMIN
		});
		expect(await setRole(admin, second.id, Role.ADMIN, code)).toMatchObject({ status: 400 });
		expect(await roleOf(second.id)).toBe(Role.USER);
	});

	test("a change refused for other reasons doesn't use up the code", async () => {
		const admin = await signedInAdmin();
		const target = await createUser();
		const code = admin.code();

		expect(await setRole(admin, admin.id, Role.USER, code)).toMatchObject({ status: 403 });
		expect(await setRole(admin, crypto.randomUUID(), Role.ADMIN, code)).toMatchObject({
			status: 404
		});
		expect(await setRole(admin, target.id, Role.ADMIN, code)).toEqual({
			success: true,
			role: Role.ADMIN
		});
	});

	test('backup codes are refused', async () => {
		const admin = await signedIn(Role.ADMIN);
		await mfa.startMfaSetup(admin.id, admin.email);
		const [row] = await db.select().from(userMfa).where(eq(userMfa.userId, admin.id));
		const secret = await mfa.decryptTotpSecret(admin.id, row.encryptedSecret);
		const [backupCode] = (await mfa.confirmMfaSetup(admin.id, totpCode(secret, -1)))!;
		const target = await createUser();

		expect(await setRole(admin, target.id, Role.ADMIN, backupCode)).toMatchObject({
			status: 400
		});
		expect(await roleOf(target.id)).toBe(Role.USER);
	});

	test('a locked second factor answers 429', async () => {
		const admin = await signedInAdmin();
		await db
			.update(userMfa)
			.set({ lockedUntil: new Date(Date.now() + 60_000) })
			.where(eq(userMfa.userId, admin.id));
		const target = await createUser();

		expect(await setRole(admin, target.id, Role.ADMIN)).toMatchObject({ status: 429 });
		expect(await roleOf(target.id)).toBe(Role.USER);
	});
});

// --- Organizations ---

type OrganizationList = Awaited<ReturnType<typeof searchOrganizations>>;

const listOrganizations = async (search: string, viewer: Awaited<ReturnType<typeof signedIn>>) =>
	(await invoke(organizations.load, {
		url: `https://scrt.link/admin/organizations${search}`,
		locals: { user: viewer }
	})) as OrganizationList;

describe('organization search', () => {
	test('finds organizations by name, white-label domain or member email', async () => {
		const admin = await signedIn(Role.ADMIN);
		const member = await createUser({ email: 'jane@needle-corp.test' });
		const byName = await createOrganization([], { name: 'Needle Industries' });
		const byDomain = await createOrganization([]);
		await createWhiteLabelSite({
			organizationId: byDomain.id,
			customDomain: 'secrets.needle.test'
		});
		const byMember = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }]);
		await createOrganization([], { name: 'Haystack' });

		const data = await listOrganizations('?q=needle', admin);

		expect(data.organizations.map((row) => row.id).sort()).toEqual(
			[byName.id, byDomain.id, byMember.id].sort()
		);
		expect(data.total).toBe(3);
	});

	test('filters by plan, sorts by members and pages', async () => {
		const admin = await signedIn(Role.ADMIN);
		const [a, b, c] = await Promise.all([createUser(), createUser(), createUser()]);
		const big = await createOrganization(
			[
				{ userId: a.id, role: MembershipRole.OWNER },
				{ userId: b.id, role: MembershipRole.MEMBER },
				{ userId: c.id, role: MembershipRole.MEMBER }
			],
			{ subscriptionTier: TierOptions.SECRET_SERVICE }
		);
		const small = await createOrganization([{ userId: a.id, role: MembershipRole.OWNER }], {
			subscriptionTier: TierOptions.SECRET_SERVICE
		});
		await createOrganization([], { subscriptionTier: TierOptions.CONFIDENTIAL });

		const sorted = await listOrganizations(
			`?tier=${TierOptions.SECRET_SERVICE}&sort=members`,
			admin
		);
		expect(sorted.organizations.map((row) => [row.id, row.memberCount])).toEqual([
			[big.id, 3],
			[small.id, 1]
		]);

		const ascending = await listOrganizations('?sort=members&dir=asc', admin);
		expect(ascending.organizations[0].memberCount).toBe(0);

		const outOfRange = await listOrganizations('?page=99', admin);
		expect(outOfRange).toMatchObject({ organizations: [], total: 3, page: 99, pageCount: 1 });
	});

	test('ignores unknown sorts and plans', async () => {
		const admin = await signedIn(Role.ADMIN);
		await createOrganization([]);

		const data = await listOrganizations("?sort=name';drop&tier=gold", admin);

		expect(data.total).toBe(1);
	});

	test('organization detail shows members and settings, 404 for unknown ids', async () => {
		const admin = await signedIn(Role.ADMIN);
		const owner = await createUser();
		const org = await createOrganization([{ userId: owner.id, role: MembershipRole.OWNER }], {
			requireMfa: true
		});

		const data = loaded(
			await invoke(organizationDetail.load, {
				params: { orgId: org.id },
				locals: { user: admin }
			})
		);
		expect(data.detail).toMatchObject({
			id: org.id,
			requireMfa: true,
			members: [expect.objectContaining({ id: owner.id, role: MembershipRole.OWNER })],
			whiteLabelSite: null
		});

		for (const orgId of [crypto.randomUUID(), 'not-a-uuid']) {
			await expect(
				orHttpError(invoke(organizationDetail.load, { params: { orgId }, locals: { user: admin } }))
			).resolves.toMatchObject({ status: 404 });
		}
	});
});

// --- Dashboards ---

describe('stats', () => {
	test('counts usage in the period and compares with the period before', async () => {
		const admin = await signedIn(Role.ADMIN);
		await recordUsage(UsageMetric.SECRET_CREATED, { dimension: 'text', count: 3 });
		await recordUsage(UsageMetric.SECRET_CREATED, { dimension: 'file' });
		await recordUsage(UsageMetric.SECRET_CREATED_VIA, { dimension: 'api', count: 4 });
		await createOrganization([]);

		const data = loaded(
			await loadLater(() =>
				invoke(stats.load, {
					url: 'https://scrt.link/admin/stats?range=7d',
					locals: { user: admin }
				})
			)
		);

		const kpi = (key: string) => data.kpis.find((item: { key: string }) => item.key === key);
		expect(kpi('secrets')).toMatchObject({ value: 4, previous: 0, change: null });
		expect(kpi('signups')).toMatchObject({ value: 1 });
		expect(kpi('organizations')).toMatchObject({ value: 1 });
		expect(data.series).toHaveLength(7);
		expect(
			data.series.reduce((sum: number, point: { secrets: number }) => sum + point.secrets, 0)
		).toBe(4);
		expect(data.secretTypes).toEqual([
			{ label: 'text', value: 3 },
			{ label: 'file', value: 1 }
		]);
		expect(data.channels).toEqual([{ label: 'api', value: 4 }]);
		expect(data.funnel[0]).toEqual({ label: 'Signed up', value: 1 });
	});

	test('counts only usable API keys towards adoption', async () => {
		const [live, expired, revoked] = await Promise.all([createUser(), createUser(), createUser()]);
		await createUser();
		await db.insert(apiKey).values([
			{ keyHash: 'live', userId: live.id },
			{ keyHash: 'expired', userId: expired.id, expiresAt: new Date(Date.now() - 1000) },
			{ keyHash: 'revoked', userId: revoked.id, revoked: true }
		]);

		const adoption = await getAdoption();
		expect(adoption.find((bar) => bar.label === 'API key')?.value).toBe(25);
	});

	test('counts active users by Zurich calendar day, each day in one period only', async () => {
		const admin = await signedIn(Role.ADMIN);
		const today = await createUser();
		const yesterday = await createUser();
		await tryRecordActiveDay(today.id);
		const [{ day }] = await db.select().from(userActiveDay);
		const before = new Date(`${day}T12:00:00Z`);
		before.setUTCDate(before.getUTCDate() - 1);
		await db
			.insert(userActiveDay)
			.values({ userId: yesterday.id, day: before.toISOString().slice(0, 10) });

		const data = loaded(
			await invoke(stats.load, {
				url: 'https://scrt.link/admin/stats?range=today',
				locals: { user: admin }
			})
		);

		const active = data.kpis.find((item: { key: string }) => item.key === 'active');
		expect(active).toMatchObject({ value: 1, previous: 1 });
	});

	test('falls back to 30 days for an unknown range, hours for today', async () => {
		const admin = await signedIn(Role.ADMIN);

		const fallback = loaded(
			await invoke(stats.load, {
				url: 'https://scrt.link/admin/stats?range=forever',
				locals: { user: admin }
			})
		);
		const today = loaded(
			await invoke(stats.load, {
				url: 'https://scrt.link/admin/stats?range=today',
				locals: { user: admin }
			})
		);

		expect(fallback).toMatchObject({ range: '30d', bucket: 'day' });
		expect(fallback.series).toHaveLength(30);
		expect(today).toMatchObject({ range: 'today', bucket: 'hour' });
	});
});

describe('marketing', () => {
	test('attributes signups to their campaign', async () => {
		const admin = await signedIn(Role.ADMIN);
		await createUser({ signupAttribution: { source: 'newsletter', campaign: 'launch' } });
		await createUser({ signupAttribution: { source: 'newsletter', campaign: 'launch' } });
		await createUser({ email: 'someone@acme-corp.test' });

		const data = loaded(
			await loadLater(() =>
				invoke(marketing.load, {
					url: 'https://scrt.link/admin/marketing?range=7d',
					locals: { user: admin }
				})
			)
		);

		expect(data).toMatchObject({ signups: 4, attributed: 2 });
		expect(data.sources).toEqual([{ label: 'newsletter', value: 2 }]);
		expect(data.campaigns).toEqual([
			expect.objectContaining({ source: 'newsletter', campaign: 'launch', signups: 2 })
		]);
		expect(data.domains.workDomains).toContainEqual({ label: 'acme-corp.test', value: 1 });
	});
});

describe('monitoring', () => {
	afterEach(() => vi.unstubAllGlobals());

	test('reports services, the nightly job and admin actions', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json({ plan: [{ type: 'free', creditsType: 'sendLimit', credits: 250 }] })
			)
		);
		const admin = await signedInAdmin();
		const target = await createUser();
		await setRole(admin, target.id, Role.ADMIN);
		await db
			.insert(cronRun)
			.values({ job: 'nightly', status: 'succeeded', finishedAt: new Date() });

		const data = loaded(await invoke(monitoring.load, { locals: { user: admin } }));

		expect(data.health.find((check: { name: string }) => check.name === 'Database')).toMatchObject({
			status: 'ok'
		});
		expect(
			data.health.find((check: { name: string }) => check.name === 'Email (Brevo)')
		).toMatchObject({
			status: 'ok',
			detail: expect.stringContaining('250 email credits')
		});
		expect(data.cronRuns).toEqual([
			expect.objectContaining({ job: 'nightly', status: 'succeeded' })
		]);
		expect(data.adminActions).toEqual([
			expect.objectContaining({
				action: AuditAction.ADMIN_USER_ROLE_CHANGED,
				actorEmail: admin.email,
				targetType: 'user',
				targetId: target.id
			})
		]);
	});

	test('a run that never finished counts as failed', async () => {
		const admin = await signedIn(Role.ADMIN);
		await db
			.insert(cronRun)
			.values({ job: 'nightly', status: 'running', startedAt: new Date(Date.now() - 3_600_000) });

		const data = loaded(await invoke(monitoring.load, { locals: { user: admin } }));

		expect(data.cronRuns[0]).toMatchObject({ status: 'failed' });
	});

	test('a service that does not answer is reported down, without failing the page', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new Error('connect ECONNREFUSED');
			})
		);
		const admin = await signedIn(Role.ADMIN);

		const data = loaded(await invoke(monitoring.load, { locals: { user: admin } }));

		expect(
			data.health.find((check: { name: string }) => check.name === 'Email (Brevo)')
		).toMatchObject({
			status: 'down',
			detail: 'connect ECONNREFUSED'
		});
	});
});
