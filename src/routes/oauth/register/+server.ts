// Dynamic Client Registration (RFC 7591) for MCP clients such as Claude and ChatGPT.
// Open by design (any client may register); what a client can do is decided by the person
// on the consent page. Rate limited per address.

import type { RequestHandler } from '@sveltejs/kit';

import { OAuthRequestError, registerClient } from '#lib/server/oauth.ts';
import { PostgresRateLimiterStore } from '#lib/server/rate-limit-store.ts';
import { dev } from '$app/env';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'POST',
	'Access-Control-Allow-Headers': 'Content-Type'
};

const REGISTRATIONS_PER_HOUR = 60;
const store = new PostgresRateLimiterStore();

export const POST: RequestHandler = async (event) => {
	if (!dev) {
		const count = await store.add(`oauth:register:${event.getClientAddress()}`, 60 * 60_000);
		if (count > REGISTRATIONS_PER_HOUR) {
			return Response.json(
				{ error: 'too_many_requests', error_description: 'Too many registrations.' },
				{ status: 429, headers: CORS }
			);
		}
	}

	try {
		const metadata = await event.request.json().catch(() => {
			throw new OAuthRequestError('invalid_client_metadata', 'The body must be JSON.');
		});
		return Response.json(await registerClient(metadata), {
			status: 201,
			headers: { ...CORS, 'Cache-Control': 'no-store' }
		});
	} catch (e) {
		if (e instanceof OAuthRequestError) {
			const response = e.toResponse();
			for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
			return response;
		}
		throw e;
	}
};

export const OPTIONS: RequestHandler = () => new Response(null, { status: 204, headers: CORS });
