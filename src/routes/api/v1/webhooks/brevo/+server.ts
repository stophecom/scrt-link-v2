// Brevo marketing webhook (server). Brevo calls it when a contact unsubscribes from
// marketing email (the link in an email) or marks one as spam; the user's consent is
// withdrawn here too, so the nightly CRM sync doesn't subscribe them again.
//
// Set up in Brevo: Marketing webhook, URL https://scrt.link/api/v1/webhooks/brevo,
// events "Unsubscribed" and "Marked as spam", token auth with BREVO_WEBHOOK_SECRET.
// The nightly sync applies any unsubscribe this missed (see reconcileUnsubscribes).
import { timingSafeEqual } from 'node:crypto';

import { error, json, type RequestHandler } from '@sveltejs/kit';

import { env } from '$env/dynamic/private';
import { optOutUnsubscribed, syncContact } from '$lib/server/crm';

// Brevo sends "unsubscribe" in the payload; "unsubscribed" is the name in its settings.
const OPT_OUT_EVENTS = new Set(['unsubscribe', 'unsubscribed', 'spam']);

type BrevoEvent = {
	event?: unknown;
	email?: unknown;
	/** Unix time of the event, in seconds. */
	ts_event?: unknown;
	date_event?: unknown;
};

/** Constant-time check of `Authorization: Bearer <BREVO_WEBHOOK_SECRET>`; never passes for an unset secret. */
const isAuthorized = (authorization: string | null) => {
	const secret = env.BREVO_WEBHOOK_SECRET;
	if (!secret || !authorization) return false;
	const expected = Buffer.from(`Bearer ${secret}`);
	const actual = Buffer.from(authorization);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
};

const eventTime = (event: BrevoEvent) => {
	if (typeof event.ts_event === 'number') return new Date(event.ts_event * 1000);
	const parsed = typeof event.date_event === 'string' ? Date.parse(event.date_event) : NaN;
	return Number.isFinite(parsed) ? new Date(parsed) : null;
};

export const POST: RequestHandler = async ({ request }) => {
	if (!isAuthorized(request.headers.get('authorization'))) {
		error(401, 'Unauthorized');
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON');
	}

	// One event per call, or a batch.
	const events = (Array.isArray(body) ? body : [body]) as BrevoEvent[];
	let optedOut = 0;
	for (const event of events) {
		if (!event || typeof event.email !== 'string' || !OPT_OUT_EVENTS.has(String(event.event))) {
			continue;
		}
		const userId = await optOutUnsubscribed(event.email, eventTime(event));
		if (userId) {
			// Takes the contact off the newsletter list and updates MARKETING_OPT_IN.
			await syncContact(userId);
			optedOut++;
		}
	}

	return json({ received: events.length, optedOut });
};
