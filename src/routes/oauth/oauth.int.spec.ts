import { isRedirect, type RequestEvent } from '@sveltejs/kit';
import { inArray } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { oauthClient } from '#lib/server/db/schema.ts';
import { purgeExpiredOAuthRows } from '#lib/server/oauth.ts';
import { invoke, makeEvent } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

import * as metadata from '../.well-known/oauth-authorization-server/+server';
import * as resourceMetadata from '../.well-known/oauth-protected-resource/[...path]/+server';
import * as consent from '../(app)/(minimal)/oauth/authorize/+page.server';
import * as mcp from '../api/mcp/+server';
import * as register from './register/+server';
import * as revoke from './revoke/+server';
import * as token from './token/+server';

const ORIGIN = 'http://localhost:5173';
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'a-very-long-pkce-code-verifier-with-enough-entropy-1234567890';

const challengeOf = async (verifier: string) =>
	Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString(
		'base64url'
	);

/** Location of the redirect a load or action throws. */
const redirectOf = async (pending: unknown) => {
	try {
		await pending;
	} catch (e) {
		if (isRedirect(e)) return new URL(e.location, ORIGIN);
		throw e;
	}
	throw new Error('Expected a redirect.');
};

/** Posts an `application/x-www-form-urlencoded` body, as OAuth clients do. */
const postForm = (
	handler: (event: RequestEvent) => Response | Promise<Response>,
	path: string,
	params: Record<string, string>
) => {
	const { event } = makeEvent<RequestEvent>({ url: `${ORIGIN}${path}`, method: 'POST' });
	(event as { request: Request }).request = new Request(`${ORIGIN}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(params)
	});
	return handler(event);
};

const registerClient = async (
	body: unknown = { client_name: 'Claude', redirect_uris: [REDIRECT_URI] }
) => {
	const response = await invoke(register.POST, { url: `${ORIGIN}/oauth/register`, json: body });
	return { response, body: await response.json() };
};

const authorizeSearch = (clientId: string, overrides: Record<string, string> = {}) =>
	`?${new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: REDIRECT_URI,
		code_challenge: '',
		code_challenge_method: 'S256',
		state: 'xyz',
		resource: `${ORIGIN}/api/mcp`,
		...overrides
	})}`;

/** Registers a client and consents for a new account; returns the authorization code. */
const authorize = async (verifier = VERIFIER) => {
	const account = await createUser();
	const { body: client } = await registerClient();
	const search = authorizeSearch(client.client_id, {
		code_challenge: await challengeOf(verifier)
	});
	const back = await redirectOf(
		invoke(consent.actions.default, {
			url: `${ORIGIN}/oauth/authorize`,
			form: { search, decision: 'allow' },
			locals: { user: sessionUser(account) }
		})
	);
	return { account, client, code: back.searchParams.get('code')! };
};

const exchangeCode = (clientId: string, code: string, verifier = VERIFIER) =>
	postForm(token.POST, '/oauth/token', {
		grant_type: 'authorization_code',
		client_id: clientId,
		code,
		code_verifier: verifier,
		redirect_uri: REDIRECT_URI
	});

/** Runs the whole flow (register, consent, code exchange) and returns the token response. */
const signIn = async () => {
	const { account, client, code } = await authorize();
	const response = await exchangeCode(client.client_id, code);
	return { account, client, code, response, tokens: await response.json() };
};

const callMcp = (accessToken?: string) =>
	invoke(mcp.POST, {
		url: `${ORIGIN}/api/mcp`,
		headers: {
			accept: 'application/json, text/event-stream',
			...(accessToken ? { authorization: `Bearer ${accessToken}` } : {})
		},
		json: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
	});

describe('OAuth for the MCP endpoint', () => {
	test('publishes discovery documents that point at each other', async () => {
		const resource = await (
			await invoke(resourceMetadata.GET, {
				url: `${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`
			})
		).json();
		expect(resource).toMatchObject({
			resource: `${ORIGIN}/api/mcp`,
			authorization_servers: [ORIGIN]
		});

		const server = await (
			await invoke(metadata.GET, { url: `${ORIGIN}/.well-known/oauth-authorization-server` })
		).json();
		expect(server).toMatchObject({
			issuer: ORIGIN,
			authorization_endpoint: `${ORIGIN}/oauth/authorize`,
			token_endpoint: `${ORIGIN}/oauth/token`,
			registration_endpoint: `${ORIGIN}/oauth/register`,
			code_challenge_methods_supported: ['S256']
		});
	});

	test('/api/mcp answers 401 with the resource metadata URL without a valid token', async () => {
		for (const accessToken of [undefined, 'not-a-token']) {
			const response = await callMcp(accessToken);
			expect(response.status).toBe(401);
			expect(response.headers.get('www-authenticate')).toContain(
				`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`
			);
		}
	});

	test('registration accepts HTTPS and loopback redirect URIs only', async () => {
		const ok = await registerClient({ redirect_uris: [REDIRECT_URI, 'http://localhost:3334/cb'] });
		expect(ok.response.status).toBe(201);
		expect(ok.body).toMatchObject({ token_endpoint_auth_method: 'none' });
		expect(ok.body.client_id).toMatch(/^mcp_/);

		for (const uri of ['http://evil.example/cb', 'javascript:alert(1)', 'https://x.test/#frag']) {
			const bad = await registerClient({ redirect_uris: [uri] });
			expect(bad.response.status).toBe(400);
			expect(bad.body.error).toBe('invalid_redirect_uri');
		}
		const secretClient = await registerClient({
			redirect_uris: [REDIRECT_URI],
			token_endpoint_auth_method: 'client_secret_basic'
		});
		expect(secretClient.response.status).toBe(400);
	});

	test('the consent page sends signed-out visitors to log in and remembers the request', async () => {
		const { body: client } = await registerClient();
		const search = authorizeSearch(client.client_id, { code_challenge: 'abc' });
		const { event, cookies } = makeEvent<Parameters<typeof consent.load>[0]>({
			url: `${ORIGIN}/oauth/authorize${search}`
		});

		const to = await redirectOf(consent.load(event));
		expect(to.pathname).toBe('/login');
		expect(cookies.get('login-return')).toBe(`/oauth/authorize${search}`);
	});

	test('the consent page shows an unknown client or redirect URI instead of redirecting', async () => {
		const account = await createUser();
		const { body: client } = await registerClient();
		for (const search of [
			authorizeSearch('mcp_unknown', { code_challenge: 'abc' }),
			authorizeSearch(client.client_id, {
				code_challenge: 'abc',
				redirect_uri: 'https://evil.example/cb'
			})
		]) {
			const data = await invoke(consent.load, {
				url: `${ORIGIN}/oauth/authorize${search}`,
				locals: { user: sessionUser(account) }
			});
			expect(data).toEqual({ status: 'invalid' });
		}
	});

	test('the consent page asks a signed-in person, and Cancel returns access_denied', async () => {
		const account = await createUser();
		const { body: client } = await registerClient();
		const search = authorizeSearch(client.client_id, { code_challenge: 'abc' });

		const data = await invoke(consent.load, {
			url: `${ORIGIN}/oauth/authorize${search}`,
			locals: { user: sessionUser(account) }
		});
		expect(data).toMatchObject({
			status: 'consent',
			clientName: 'Claude',
			redirectHost: 'claude.ai',
			email: account.email
		});

		const back = await redirectOf(
			invoke(consent.actions.default, {
				url: `${ORIGIN}/oauth/authorize`,
				form: { search, decision: 'deny' },
				locals: { user: sessionUser(account) }
			})
		);
		expect(`${back.origin}${back.pathname}`).toBe(REDIRECT_URI);
		expect(Object.fromEntries(back.searchParams)).toEqual({ error: 'access_denied', state: 'xyz' });
	});

	test('an invalid request is shown, never redirected to the client', async () => {
		// Anyone can register a client: an error redirect without the person acting on
		// the page would be an open redirect to any HTTPS URL.
		const account = await createUser();
		const { body: client } = await registerClient();
		const search = authorizeSearch(client.client_id, {
			code_challenge_method: 'plain',
			code_challenge: 'abc'
		});
		for (const user of [sessionUser(account), null]) {
			const data = await invoke(consent.load, {
				url: `${ORIGIN}/oauth/authorize${search}`,
				locals: { user }
			});
			expect(data).toEqual({ status: 'invalid' });
		}
	});

	test('a resource that is not a URL is invalid_target, not a server error', async () => {
		const account = await createUser();
		const { body: client } = await registerClient();
		const search = authorizeSearch(client.client_id, {
			code_challenge: await challengeOf(VERIFIER)
		});
		const back = await redirectOf(
			invoke(consent.actions.default, {
				url: `${ORIGIN}/oauth/authorize`,
				form: { search, decision: 'allow' },
				locals: { user: sessionUser(account) }
			})
		);
		const response = await postForm(token.POST, '/oauth/token', {
			grant_type: 'authorization_code',
			client_id: client.client_id,
			code: back.searchParams.get('code')!,
			code_verifier: VERIFIER,
			resource: 'not a url'
		});
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: 'invalid_target' });
	});

	test('allowing issues tokens that open /api/mcp for that account', async () => {
		const { response, tokens } = await signIn();
		expect(response.status).toBe(200);
		expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'mcp' });

		const mcpResponse = await callMcp(tokens.access_token);
		expect(mcpResponse.status).toBe(200);
		// JSON or a one-event SSE stream, depending on the protocol version negotiated.
		const body = await mcpResponse.text();
		const { result } = JSON.parse(body.startsWith('{') ? body : body.split('data: ')[1]);
		expect(result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
			'create_secret',
			'list_secrets',
			'store_secret'
		]);
	});

	test('a code works once, only with its PKCE verifier', async () => {
		const account = await createUser();
		const { body: client } = await registerClient();
		const search = authorizeSearch(client.client_id, {
			code_challenge: await challengeOf(VERIFIER)
		});
		const back = await redirectOf(
			invoke(consent.actions.default, {
				url: `${ORIGIN}/oauth/authorize`,
				form: { search, decision: 'allow' },
				locals: { user: sessionUser(account) }
			})
		);
		const code = back.searchParams.get('code')!;
		const exchange = (verifier: string) =>
			postForm(token.POST, '/oauth/token', {
				grant_type: 'authorization_code',
				client_id: client.client_id,
				code,
				code_verifier: verifier
			});

		// A wrong verifier also uses the code up: a stolen code can't be retried.
		expect((await exchange('wrong-verifier')).status).toBe(400);
		const replay = await exchange(VERIFIER);
		expect(replay.status).toBe(400);
		expect((await replay.json()).error).toBe('invalid_grant');
	});

	test('refresh tokens rotate, and revoking ends the whole grant', async () => {
		const { client, tokens } = await signIn();
		const refresh = (refreshToken: string) =>
			postForm(token.POST, '/oauth/token', {
				grant_type: 'refresh_token',
				client_id: client.client_id,
				refresh_token: refreshToken
			});

		const first = await refresh(tokens.refresh_token);
		expect(first.status).toBe(200);
		const rotated = await first.json();
		expect(rotated.refresh_token).not.toBe(tokens.refresh_token);
		expect((await refresh(tokens.refresh_token)).status).toBe(400);

		const revoked = await postForm(revoke.POST, '/oauth/revoke', {
			token: rotated.refresh_token
		});
		expect(revoked.status).toBe(200);
		expect((await callMcp(rotated.access_token)).status).toBe(401);
		expect((await callMcp(tokens.access_token)).status).toBe(401);
		expect((await refresh(rotated.refresh_token)).status).toBe(400);
	});

	test('refuses a code_verifier outside the RFC 7636 format, even with a matching challenge', async () => {
		const verifier = 'too-short';
		const { client, code } = await authorize(verifier);
		const response = await exchangeCode(client.client_id, code, verifier);
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('invalid_grant');
	});

	test('a replayed code revokes the tokens it was exchanged for', async () => {
		const { client, code, tokens } = await signIn();
		expect((await callMcp(tokens.access_token)).status).toBe(200);

		const replay = await exchangeCode(client.client_id, code);
		expect(replay.status).toBe(400);
		expect((await callMcp(tokens.access_token)).status).toBe(401);
	});

	test('a reused refresh token revokes the whole grant', async () => {
		const { client, tokens } = await signIn();
		const refresh = (refreshToken: string) =>
			postForm(token.POST, '/oauth/token', {
				grant_type: 'refresh_token',
				client_id: client.client_id,
				refresh_token: refreshToken
			});

		const rotated = await (await refresh(tokens.refresh_token)).json();
		expect((await callMcp(rotated.access_token)).status).toBe(200);

		// The old refresh token again: one of the two holders is not the client.
		expect((await refresh(tokens.refresh_token)).status).toBe(400);
		expect((await callMcp(rotated.access_token)).status).toBe(401);
		expect((await refresh(rotated.refresh_token)).status).toBe(400);
	});

	test('the cleanup removes clients registered long ago that hold no tokens', async () => {
		const longAgo = new Date(Date.now() - 31 * 24 * 60 * 60_000);
		const { body: unused } = await registerClient();
		const { client: inUse } = await signIn();
		const { body: recent } = await registerClient();
		await db
			.update(oauthClient)
			.set({ createdAt: longAgo })
			.where(inArray(oauthClient.id, [unused.client_id, inUse.client_id]));

		await purgeExpiredOAuthRows();

		const left = (await db.select({ id: oauthClient.id }).from(oauthClient)).map((c) => c.id);
		expect(left.sort()).toEqual([inUse.client_id, recent.client_id].sort());
	});
});
