import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { session, user } from '#lib/server/db/schema.ts';
import { SIGNUP_ATTRIBUTION_COOKIE } from '#lib/server/signup-attribution.ts';
import { invoke, makeEvent } from '#test/integration/event.ts';
import { createUser } from '#test/integration/factories.ts';

vi.mock('#lib/server/user.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/user.ts')>()),
	welcomeNewUser: vi.fn()
}));

const { GET } = await import('./+server');

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

const STATE = 'state-123';
const VERIFIER = 'verifier-123';
const validCookies = { google_oauth_state: STATE, google_code_verifier: VERIFIER };

type GoogleProfile = {
	sub: string;
	email: string;
	email_verified?: boolean;
	name?: string;
	picture?: string;
};

type Boundary = {
	/** Token endpoint response; a thrown error stands for a network failure. */
	token?: () => Response;
	userinfo?: () => Response;
};

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

/**
 * Stubs the HTTP boundary to Google: the token and userinfo endpoints. Every other
 * URL fails the test, so a request to anywhere else is caught.
 */
const mockGoogle = (profile: GoogleProfile, boundary: Boundary = {}) => {
	const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : input.toString();
		if (url === TOKEN_ENDPOINT) {
			return boundary.token
				? boundary.token()
				: json({ access_token: 'access-token', token_type: 'Bearer', expires_in: 3599 });
		}
		if (url === USERINFO_ENDPOINT) {
			return boundary.userinfo ? boundary.userinfo() : json(profile);
		}
		throw new Error(`Unexpected fetch to ${url} (${init?.method ?? 'GET'})`);
	});
	vi.stubGlobal('fetch', fetchMock);

	const callsTo = (url: string) => fetchMock.mock.calls.filter(([input]) => String(input) === url);
	return { fetchMock, callsTo };
};

const callback = (
	query = `code=abc&state=${STATE}`,
	cookies: Record<string, string> = validCookies
) => invoke(GET, { url: `http://localhost:5173/login/google/callback?${query}`, cookies });

const sessionsOf = async (userId: string) =>
	db.select().from(session).where(eq(session.userId, userId));

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('Google OAuth callback', () => {
	describe('state and PKCE verifier', () => {
		test('a state mismatch is rejected before any token exchange', async () => {
			const { fetchMock } = mockGoogle({
				sub: 'g1',
				email: 'a@example.test',
				email_verified: true
			});

			const response = await callback('code=abc&state=forged');

			expect(response.status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		test('a missing state cookie is rejected', async () => {
			const { fetchMock } = mockGoogle({
				sub: 'g1',
				email: 'a@example.test',
				email_verified: true
			});

			const response = await callback(undefined, { google_code_verifier: VERIFIER });

			expect(response.status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		test('a missing state parameter is rejected', async () => {
			const { fetchMock } = mockGoogle({
				sub: 'g1',
				email: 'a@example.test',
				email_verified: true
			});

			const response = await callback('code=abc');

			expect(response.status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		test('a missing code verifier cookie is rejected', async () => {
			const { fetchMock } = mockGoogle({
				sub: 'g1',
				email: 'a@example.test',
				email_verified: true
			});

			const response = await callback(undefined, { google_oauth_state: STATE });

			expect(response.status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		test('a missing authorization code is rejected', async () => {
			const { fetchMock } = mockGoogle({
				sub: 'g1',
				email: 'a@example.test',
				email_verified: true
			});

			const response = await callback(`state=${STATE}`);

			expect(response.status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});

	describe('valid state', () => {
		test('sends the code and PKCE verifier to Google with client credentials', async () => {
			await createUser({ email: 'owner@example.test' });
			const { callsTo } = mockGoogle({
				sub: 'g-owner',
				email: 'owner@example.test',
				email_verified: true
			});

			await callback();

			const [[, tokenInit]] = callsTo(TOKEN_ENDPOINT);
			expect(tokenInit?.method).toBe('POST');
			const headers = new Headers(tokenInit?.headers);
			expect(headers.get('content-type')).toBe('application/x-www-form-urlencoded');
			expect(headers.get('authorization')).toBe(
				`Basic ${btoa('test-google-client-id:test-google-client-secret')}`
			);
			const body = new URLSearchParams(String(tokenInit?.body));
			expect(Object.fromEntries(body)).toEqual({
				grant_type: 'authorization_code',
				code: 'abc',
				redirect_uri: 'https://localhost:5173/login/google/callback',
				code_verifier: VERIFIER
			});

			const [[, userinfoInit]] = callsTo(USERINFO_ENDPOINT);
			expect(new Headers(userinfoInit?.headers).get('authorization')).toBe('Bearer access-token');
		});

		test('a verified Google email signs into the existing account and links it', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			mockGoogle({ sub: 'g-owner', email: 'owner@example.test', email_verified: true });

			const response = await callback();

			expect(response.status).toBe(302);
			expect(await sessionsOf(existing.id)).toHaveLength(1);
			const [row] = await db.select().from(user).where(eq(user.id, existing.id));
			expect(row.googleId).toBe('g-owner');
		});

		test('a new Google account creates a user and asks it to set a password', async () => {
			mockGoogle({
				sub: 'g-new',
				email: 'new@example.test',
				email_verified: true,
				name: 'New User'
			});

			const response = await callback();

			expect(response.status).toBe(302);
			expect(response.headers.get('location')).toBe('/set-password');
			const [row] = await db.select().from(user).where(eq(user.email, 'new@example.test'));
			expect(row).toMatchObject({ googleId: 'g-new', emailVerified: true });
			expect(await sessionsOf(row.id)).toHaveLength(1);
		});

		test('a new account stores the campaign of the signup visit and clears its cookie', async () => {
			mockGoogle({ sub: 'g-ad', email: 'ad@example.test', email_verified: true });
			const { event, cookies } = makeEvent<RequestEvent>({
				url: `http://localhost:5173/login/google/callback?code=abc&state=${STATE}`,
				cookies: {
					...validCookies,
					[SIGNUP_ATTRIBUTION_COOKIE]: JSON.stringify({ source: 'google', medium: 'cpc' })
				}
			});

			await GET(event);

			const [row] = await db.select().from(user).where(eq(user.email, 'ad@example.test'));
			expect(row.signupAttribution).toEqual({ source: 'google', medium: 'cpc' });
			expect(cookies.has(SIGNUP_ATTRIBUTION_COOKIE)).toBe(false);
		});

		test('signing into an existing account never sets or overwrites its campaign', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			mockGoogle({ sub: 'g-owner', email: 'owner@example.test', email_verified: true });

			await callback(`code=abc&state=${STATE}`, {
				...validCookies,
				[SIGNUP_ATTRIBUTION_COOKIE]: JSON.stringify({ source: 'google' })
			});

			const [row] = await db.select().from(user).where(eq(user.id, existing.id));
			expect(row.signupAttribution).toBeNull();
		});

		test('an unverified Google email cannot take over an existing account', async () => {
			// Anyone can put an arbitrary, unverified email on a Google account.
			const victim = await createUser({ email: 'victim@example.test', emailVerified: true });
			mockGoogle({ sub: 'g-attacker', email: 'victim@example.test', email_verified: false });

			const response = await callback();

			expect(response.status).toBeGreaterThanOrEqual(400);
			expect(await sessionsOf(victim.id)).toHaveLength(0);
			const [row] = await db.select().from(user).where(eq(user.id, victim.id));
			expect(row.googleId).toBeNull();
			expect(row.emailVerified).toBe(true);
		});

		test('an unverified Google email does not create an account either', async () => {
			mockGoogle({ sub: 'g-new', email: 'new@example.test', email_verified: false });

			const response = await callback();

			expect(response.status).toBeGreaterThanOrEqual(400);
			expect(await db.select().from(user).where(eq(user.email, 'new@example.test'))).toEqual([]);
		});
	});

	describe('token exchange failure', () => {
		test('an OAuth error from Google does not sign anyone in', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			const { callsTo } = mockGoogle(
				{ sub: 'g', email: 'owner@example.test', email_verified: true },
				{
					token: () => json({ error: 'invalid_grant', error_description: 'Bad Request' }, 400)
				}
			);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			const response = await callback();

			expect(response.status).toBe(500);
			expect(callsTo(USERINFO_ENDPOINT)).toHaveLength(0);
			expect(await sessionsOf(existing.id)).toHaveLength(0);
		});

		test('a token response without an access token does not sign anyone in', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			const { callsTo } = mockGoogle(
				{ sub: 'g', email: 'owner@example.test', email_verified: true },
				{ token: () => json({ token_type: 'Bearer' }) }
			);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			const response = await callback();

			expect(response.status).toBe(500);
			expect(callsTo(USERINFO_ENDPOINT)).toHaveLength(0);
			expect(await sessionsOf(existing.id)).toHaveLength(0);
		});

		test('Google being unreachable does not sign anyone in', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			mockGoogle(
				{ sub: 'g', email: 'owner@example.test', email_verified: true },
				{
					token: () => {
						throw new TypeError('fetch failed');
					}
				}
			);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			const response = await callback();

			expect(response.status).toBe(500);
			expect(await sessionsOf(existing.id)).toHaveLength(0);
		});

		test('a failed userinfo request does not sign anyone in', async () => {
			const existing = await createUser({ email: 'owner@example.test' });
			mockGoogle(
				{ sub: 'g', email: 'owner@example.test', email_verified: true },
				{ userinfo: () => json({ error: 'invalid_token' }, 401) }
			);
			vi.spyOn(console, 'error').mockImplementation(() => {});

			const response = await callback();

			expect(response.status).toBeGreaterThanOrEqual(400);
			expect(await sessionsOf(existing.id)).toHaveLength(0);
		});
	});
});
