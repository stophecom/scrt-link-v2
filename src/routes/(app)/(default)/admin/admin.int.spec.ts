// Integration tests for the /admin area: the admin check in every load and
// action (they run without the hooks here, so without the -guard.ts), user
// search, and role changes with their audit trail. Real Postgres.

import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { AuditAction } from '#lib/data/audit.ts';
import { MembershipRole, Role } from '#lib/data/enums.ts';
import type { searchUsers } from '#lib/server/admin.ts';
import { db } from '#lib/server/db/index.ts';
import { auditEvent, user } from '#lib/server/db/schema.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import { createOrganization, createUser, sessionUser } from '#test/integration/factories.ts';

const overview = await import('./+page.server');
const users = await import('./users/+page.server');
const userDetail = await import('./users/[userId]/+page.server');
const emailPreviews = await import('./email-previews/+page.server');
const oldAdmin = await import('../account/admin/[...path]/+server');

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

const setRole = (
	viewer: Awaited<ReturnType<typeof signedIn>>,
	targetUserId: string,
	role: string
) =>
	invoke(userDetail.actions.setRole, {
		form: { role },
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
		const data = await invoke(overview.load, { locals: { user: admin } });
		expect(data).toMatchObject({ totalUsers: expect.any(Number) });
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
		const admin = await signedIn(Role.ADMIN);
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
		const admin = await signedIn(Role.ADMIN);
		const other = await createUser({ role: Role.ADMIN });

		const result = await setRole(admin, other.id, Role.USER);

		expect(result).toEqual({ success: true, role: Role.USER });
		expect(await roleOf(other.id)).toBe(Role.USER);
		expect((await adminEvents())[0].metadata).toEqual({ from: Role.ADMIN, to: Role.USER });
	});

	test('an admin cannot remove their own admin role', async () => {
		const admin = await signedIn(Role.ADMIN);

		const result = await setRole(admin, admin.id, Role.USER);

		expect(result).toMatchObject({ status: 403 });
		expect(await roleOf(admin.id)).toBe(Role.ADMIN);
		expect(await adminEvents()).toEqual([]);
	});

	test('an admin demoted meanwhile can no longer change roles', async () => {
		// The session still says admin, the database no longer does.
		const stale = await signedIn(Role.ADMIN);
		await db.update(user).set({ role: Role.USER }).where(eq(user.id, stale.id));
		const target = await createUser();

		const result = await setRole(stale, target.id, Role.ADMIN);

		expect(result).toMatchObject({ status: 403 });
		expect(await roleOf(target.id)).toBe(Role.USER);
	});

	test('two admins revoking each other at once leave one admin', async () => {
		const a = await signedIn(Role.ADMIN);
		const b = await signedIn(Role.ADMIN);

		await Promise.all([setRole(a, b.id, Role.USER), setRole(b, a.id, Role.USER)]);

		const roles = [await roleOf(a.id), await roleOf(b.id)];
		expect(roles.filter((role) => role === Role.ADMIN)).toHaveLength(1);
		expect(await adminEvents()).toHaveLength(1);
	});

	test('setting the role a user already has records nothing', async () => {
		const admin = await signedIn(Role.ADMIN);
		const target = await createUser({ role: Role.USER });

		const result = await setRole(admin, target.id, Role.USER);

		expect(result).toEqual({ success: true, role: Role.USER });
		expect(await adminEvents()).toEqual([]);
	});

	test('rejects an unknown role or user', async () => {
		const admin = await signedIn(Role.ADMIN);
		const target = await createUser();

		expect(await setRole(admin, target.id, 'superuser')).toMatchObject({ status: 400 });
		expect(await setRole(admin, crypto.randomUUID(), Role.ADMIN)).toMatchObject({ status: 404 });
		expect(await roleOf(target.id)).toBe(Role.USER);
	});
});
