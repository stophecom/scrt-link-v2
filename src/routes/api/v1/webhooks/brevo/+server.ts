// Brevo marketing webhook (server). Brevo calls it when a contact unsubscribes from
// marketing email (the link in an email) or marks one as spam; the user's consent is
// withdrawn here too, so the nightly CRM sync doesn't subscribe them again.
//
// Set up in Brevo: Marketing webhook, URL https://scrt.link/api/v1/webhooks/brevo,
// events "Unsubscribed" and "Complaint", token auth with BREVO_WEBHOOK_SECRET.
// The nightly sync applies any unsubscribe this missed (see reconcileUnsubscribes).
import { timingSafeEqual } from 'node:crypto';

import { error, json, type RequestHandler } from '@sveltejs/kit';

import { isOwnListUnsubscribe, optOutUnsubscribed, syncContacts } from '#lib/server/crm.ts';
import { BREVO_WEBHOOK_SECRET } from '$app/env/private';

// The names in Brevo's settings ("Unsubscribed", "Complaint") differ from those in the
// payload ("unsubscribe", "spam"): accept both.
const UNSUBSCRIBE_EVENTS = new Set(['unsubscribe', 'unsubscribed']);
const COMPLAINT_EVENTS = new Set(['spam', 'complaint']);

type BrevoEvent = {
	event?: unknown;
	email?: unknown;
	/** Unix time of the event, in seconds (a number, or a string of digits). */
	ts_event?: unknown;
	/** The lists the contact unsubscribed from. */
	list_id?: unknown;
};

/** Constant-time check of `Authorization: Bearer <BREVO_WEBHOOK_SECRET>`; never passes for an unset secret. */
const isAuthorized = (authorization: string | null) => {
	const secret = BREVO_WEBHOOK_SECRET;
	if (!secret || !authorization) return false;
	const expected = Buffer.from(`Bearer ${secret}`);
	const actual = Buffer.from(authorization);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
};

// Only ts_event: date_event has no timezone (Brevo sends the account's local time).
// Without it the event is taken as just now, which is when Brevo sends it.
const eventTime = (event: BrevoEvent) => {
	const seconds = Number(event.ts_event);
	return event.ts_event !== '' && Number.isFinite(seconds) && seconds > 0
		? new Date(seconds * 1000)
		: new Date();
};

/** Whether the event withdraws consent to our marketing email. */
const isOptOut = (event: BrevoEvent) => {
	const name = String(event.event);
	// A spam complaint is about the sender, whatever the list.
	if (COMPLAINT_EVENTS.has(name)) return true;
	if (!UNSUBSCRIBE_EVENTS.has(name)) return false;
	// Unsubscribing from a list someone else in the Brevo account manages doesn't concern us.
	const lists = Array.isArray(event.list_id) ? event.list_id.map(Number) : [];
	return isOwnListUnsubscribe(lists);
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
		if (!event || typeof event.email !== 'string' || !isOptOut(event)) continue;
		const userIds = await optOutUnsubscribed(event.email, eventTime(event));
		// Takes the contacts off the newsletter list and updates MARKETING_OPT_IN.
		await syncContacts(userIds);
		optedOut += userIds.length;
	}

	return json({ received: events.length, optedOut });
};
