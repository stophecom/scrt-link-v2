// Integration tests for route protection: the real `handleGuards` hook from
// hooks.server.ts, with the real `-guard.ts` files it discovers, against a real
// database. Runs in Node (Vitest `integration` project).

import { readdirSync } from 'node:fs';

import { sha256Hash } from '@scrt-link/core';
import { isHttpError, isRedirect, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { generateBase64Token } from '#lib/crypto.ts';
import { MembershipRole, Role } from '#lib/data/enums.ts';
import { sessionCookieName } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { session } from '#lib/server/db/schema.ts';
import { getWhiteLabelSiteByHost } from '#lib/server/whiteLabelSite.ts';
import { type EventInit, makeEvent } from '#test/integration/event.ts';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite,
	sessionUser
} from '#test/integration/factories.ts';

import { handleGuards } from './hooks.server';

// --- Helpers ---

type Outcome =
	| { kind: 'allowed' }
	| { kind: 'redirect'; status: number; location: string }
	| { kind: 'error'; status: number }
	| { kind: 'response'; status: number };

/**
 * Runs the guard hook for a request to `routeId` (SvelteKit's route id, groups
 * included) and reports whether it reached the route, was redirected or was refused.
 */
const runGuards = async (routeId: string, init: EventInit = {}) => {
	const { event } = makeEvent<RequestEvent>(init);
	Reflect.set(event, 'route', { id: routeId });

	const reached = new Response('reached the route');
	let outcome: Outcome;
	try {
		const response = await handleGuards({ event, resolve: async () => reached });
		// Only a request that got through to `resolve` counts as allowed: a denial may
		// also come back as a returned Response (svelte-guard's `onDeny`).
		outcome =
			response === reached ? { kind: 'allowed' } : { kind: 'response', status: response.status };
	} catch (e) {
		if (isRedirect(e)) outcome = { kind: 'redirect', status: e.status, location: e.location };
		else if (isHttpError(e)) outcome = { kind: 'error', status: e.status };
		else throw e;
	}
	return { outcome, event };
};

const signedIn = async (role = Role.USER) => sessionUser(await createUser({ role }));

const OLD_ADMIN_REDIRECT = '/(app)/(default)/account/admin/[...path]';

/** The route ids of every page and endpoint under `src/routes/<dir>`, read from disk. */
const routeIdsUnder = (dir: string) => {
	const root = new URL(`./routes${dir}/`, import.meta.url);
	const ids = readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter((file) => /(^|\/)\+(page\.svelte|page\.server\.ts|server\.ts)$/.test(file))
		.map((file) => `${dir}/${file}`.replace(/\/[^/]+$/, ''));
	return [...new Set(ids)].sort();
};

// Every route behind the account guard, so a route that slips out of its
// coverage (e.g. a moved directory) fails here.
const ACCOUNT_ROUTES = routeIdsUnder('/(app)/(default)/account');
const ADMIN_ROUTES = routeIdsUnder('/(app)/(default)/admin');
const WL_ACCOUNT_ROUTES = routeIdsUnder('/white-label/[domain]/(default)/account');

test('the route lists are read from disk', () => {
	expect(ACCOUNT_ROUTES).toContain('/(app)/(default)/account/org/[orgId]/logs/export');
	expect(ACCOUNT_ROUTES).toContain(OLD_ADMIN_REDIRECT);
	expect(ADMIN_ROUTES).toEqual(
		expect.arrayContaining([
			'/(app)/(default)/admin',
			'/(app)/(default)/admin/users',
			'/(app)/(default)/admin/users/[userId]',
			'/(app)/(default)/admin/email-previews'
		])
	);
	expect(WL_ACCOUNT_ROUTES).toContain('/white-label/[domain]/(default)/account/settings');
});

// --- App account area ---

describe('account guard', () => {
	test.each(ACCOUNT_ROUTES)('signed out: %s redirects to /signup', async (routeId) => {
		const { outcome } = await runGuards(routeId);

		expect(outcome).toEqual({ kind: 'redirect', status: 307, location: '/signup' });
	});

	test('a signed-in user reaches their account pages', async () => {
		const user = await signedIn();

		for (const routeId of ACCOUNT_ROUTES) {
			const { outcome } = await runGuards(routeId, { locals: { user } });
			expect(outcome, routeId).toEqual({ kind: 'allowed' });
		}
	});

	test('routes outside the account area are not guarded', async () => {
		for (const routeId of ['/(app)/(default)', '/(app)/(minimal)/login', '/api/v1/secrets', null]) {
			const { outcome } = await runGuards(routeId as string);
			expect(outcome, String(routeId)).toEqual({ kind: 'allowed' });
		}
	});
});

describe('admin guard', () => {
	test.each(ADMIN_ROUTES)('signed out: %s redirects to /login', async (routeId) => {
		const { outcome } = await runGuards(routeId);

		expect(outcome).toEqual({ kind: 'redirect', status: 307, location: '/login' });
	});

	test.each(ADMIN_ROUTES)('a normal user is sent away from %s', async (routeId) => {
		const user = await signedIn();

		const { outcome } = await runGuards(routeId, { locals: { user } });

		expect(outcome).toEqual({ kind: 'redirect', status: 307, location: '/' });
	});

	test.each(ADMIN_ROUTES)('an admin reaches %s', async (routeId) => {
		const admin = await signedIn(Role.ADMIN);

		const { outcome } = await runGuards(routeId, { locals: { user: admin } });

		expect(outcome).toEqual({ kind: 'allowed' });
	});
});

// --- White-label sites ---

describe('white-label guards', () => {
	const WL_ACCOUNT = '/white-label/[domain]/(default)/account/settings';
	const WL_LOGIN = '/white-label/[domain]/(minimal)/login';

	/** A request to the tenant's own domain, with `locals` as the hooks before the guards set them. */
	const onTenant = async (domain: string, locals: EventInit['locals'] = {}) => ({
		url: `https://${domain}/`,
		params: { domain },
		locals: { whiteLabelSite: (await getWhiteLabelSiteByHost(domain)) ?? null, ...locals }
	});

	test('preview on the app host: signed out is sent to /login', async () => {
		const site = await createWhiteLabelSite({ published: true });

		const { outcome } = await runGuards(WL_LOGIN, {
			params: { domain: site.customDomain! },
			locals: { whiteLabelSite: site }
		});

		expect(outcome).toEqual({ kind: 'redirect', status: 307, location: '/login' });
	});

	test('preview on the app host: the owner gets in, another user does not', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite({ published: true, userId: owner.id });
		const init = { params: { domain: site.customDomain! } };

		const asOwner = await runGuards(WL_ACCOUNT, {
			...init,
			locals: { whiteLabelSite: site, user: sessionUser(owner) }
		});
		const asStranger = await runGuards(WL_ACCOUNT, {
			...init,
			locals: { whiteLabelSite: site, user: await signedIn() }
		});

		expect(asOwner.outcome).toEqual({ kind: 'allowed' });
		expect(asStranger.outcome).toEqual({ kind: 'redirect', status: 307, location: '/login' });
	});

	test('tenant domain: the account area refuses signed-out visitors', async () => {
		const site = await createWhiteLabelSite({ published: true });

		for (const routeId of WL_ACCOUNT_ROUTES) {
			const { outcome } = await runGuards(routeId, await onTenant(site.customDomain!));
			expect(outcome, routeId).toEqual({ kind: 'error', status: 403 });
		}
	});

	test('tenant domain: an org member reaches the account area', async () => {
		const member = await createUser();
		const org = await createOrganization([{ userId: member.id, role: MembershipRole.MEMBER }]);
		const site = await createWhiteLabelSite({ published: true, organizationId: org.id });

		const { outcome } = await runGuards(
			WL_ACCOUNT,
			await onTenant(site.customDomain!, { user: sessionUser(member) })
		);

		expect(outcome).toEqual({ kind: 'allowed' });
	});

	test('tenant domain: an outsider is signed out and refused', async () => {
		const org = await createOrganization([]);
		const site = await createWhiteLabelSite({ published: true, organizationId: org.id });
		const outsider = await createUser();
		const token = generateBase64Token();
		const [row] = await db
			.insert(session)
			.values({
				id: await sha256Hash(token),
				userId: outsider.id,
				expiresAt: new Date(Date.now() + 60_000)
			})
			.returning();

		const { outcome, event } = await runGuards(WL_ACCOUNT, {
			...(await onTenant(site.customDomain!, { user: sessionUser(outsider), session: row })),
			cookies: { [sessionCookieName]: token }
		});

		expect(outcome).toEqual({ kind: 'error', status: 403 });
		expect(event.locals.user).toBeNull();
		expect(await db.select().from(session).where(eq(session.id, row.id))).toEqual([]);
	});

	test('tenant domain: an unpublished site serves nothing', async () => {
		const site = await createWhiteLabelSite({ published: false });

		const { outcome } = await runGuards(WL_LOGIN, await onTenant(site.customDomain!));

		expect(outcome).toEqual({ kind: 'error', status: 403 });
	});
});
