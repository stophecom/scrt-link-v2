import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import type { CrmContact } from '#lib/server/email/types.ts';
import { invoke, orHttpError } from '#test/integration/event.ts';
import { createUser } from '#test/integration/factories.ts';

const crm = vi.hoisted(() => ({
	configured: true,
	listIds: [2, 7],
	upsert: vi.fn<(contact: CrmContact) => Promise<void>>(async () => {}),
	delete: vi.fn(async () => {}),
	import: vi.fn(async () => {}),
	defineAttributes: vi.fn(async () => {}),
	unsubscribed: vi.fn(async () => []),
	unsubscribedAt: vi.fn(async () => null)
}));
vi.mock('#lib/server/email/index.ts', () => ({ getAudiences: () => crm }));

const { POST } = await import('./+server');

const WEBHOOK_SECRET = 'test-brevo-webhook-secret'; // .env.test
const DAY = 24 * 60 * 60 * 1000;

const deliver = (body: unknown, authorization = `Bearer ${WEBHOOK_SECRET}`) =>
	orHttpError(
		invoke(POST, {
			method: 'POST',
			headers: { authorization, 'content-type': 'application/json' },
			json: body
		})
	);

const unsubscribe = (email: string, at = new Date(), event = 'unsubscribe') => ({
	event,
	email,
	ts_event: Math.floor(at.getTime() / 1000),
	list_id: [7]
});

const consentOf = async (userId: string) => {
	const [row] = await db
		.select({ optIn: user.marketingOptIn, changedAt: user.marketingOptInChangedAt })
		.from(user)
		.where(eq(user.id, userId));
	return row;
};

beforeEach(() => crm.upsert.mockClear());

describe('brevo webhook', () => {
	test('rejects calls without the token', async () => {
		const account = await createUser({ marketingOptIn: true });

		for (const authorization of ['', 'Bearer wrong']) {
			const response = await deliver(unsubscribe(account.email), authorization);
			expect(response.status).toBe(401);
		}
		expect((await consentOf(account.id)).optIn).toBe(true);
	});

	test('an unsubscribe withdraws consent and takes the contact off the newsletter', async () => {
		const account = await createUser({ email: 'jane@acme.example', marketingOptIn: true });
		const at = new Date(Math.floor(Date.now() / 1000) * 1000);

		// Brevo may send the address in another case than we stored it.
		const response = await deliver(unsubscribe('Jane@Acme.example', at));

		expect(response.status).toBe(200);
		expect(await consentOf(account.id)).toEqual({ optIn: false, changedAt: at });
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ externalId: account.id, newsletter: false })
		);
	});

	test('a spam complaint counts as an unsubscribe; other events are ignored', async () => {
		const spam = await createUser({ marketingOptIn: true });
		const opened = await createUser({ marketingOptIn: true });

		const response = await deliver([
			unsubscribe(spam.email, new Date(), 'spam'),
			unsubscribe(opened.email, new Date(), 'opened')
		]);

		expect(await (response as Response).json()).toEqual({ received: 2, optedOut: 1 });
		expect((await consentOf(spam.id)).optIn).toBe(false);
		expect((await consentOf(opened.id)).optIn).toBe(true);
	});

	test('the "complaint" name counts too; ts_event may be a string', async () => {
		const account = await createUser({ marketingOptIn: true });
		const at = new Date(Math.floor(Date.now() / 1000) * 1000);

		await deliver({
			event: 'complaint',
			email: account.email,
			ts_event: String(at.getTime() / 1000)
		});

		expect(await consentOf(account.id)).toEqual({ optIn: false, changedAt: at });
	});

	test('without ts_event the event is taken as now', async () => {
		const account = await createUser({ marketingOptIn: true });
		const before = Date.now();

		await deliver({
			event: 'unsubscribe',
			email: account.email,
			date_event: '2020-01-01 10:00:00'
		});

		const { optIn, changedAt } = await consentOf(account.id);
		expect(optIn).toBe(false);
		expect(changedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
	});

	test('an unsubscribe from a list we do not manage is ignored', async () => {
		const other = await createUser({ marketingOptIn: true });
		const ours = await createUser({ marketingOptIn: true });
		const everyList = await createUser({ marketingOptIn: true });

		await deliver([
			{ ...unsubscribe(other.email), list_id: [42] },
			{ ...unsubscribe(ours.email), list_id: [42, 2] },
			{ event: 'unsubscribe', email: everyList.email }
		]);

		expect((await consentOf(other.id)).optIn).toBe(true);
		expect((await consentOf(ours.id)).optIn).toBe(false);
		expect((await consentOf(everyList.id)).optIn).toBe(false);
	});

	test('every account with the address is opted out, whatever its case', async () => {
		const google = await createUser({ email: 'Jane@Acme.example', marketingOptIn: true });
		const form = await createUser({ email: 'jane@acme.example', marketingOptIn: true });

		const response = await deliver(unsubscribe('JANE@acme.example'));

		expect(await (response as Response).json()).toEqual({ received: 1, optedOut: 2 });
		expect((await consentOf(google.id)).optIn).toBe(false);
		expect((await consentOf(form.id)).optIn).toBe(false);
	});

	test('rejects a body that is not JSON', async () => {
		const response = await orHttpError(
			invoke(POST, { method: 'POST', headers: { authorization: `Bearer ${WEBHOOK_SECRET}` } })
		);
		expect(response.status).toBe(400);
	});

	test('an opt-in newer than the unsubscribe is kept', async () => {
		const account = await createUser({
			marketingOptIn: true,
			marketingOptInChangedAt: new Date(Date.now() - DAY)
		});

		await deliver(unsubscribe(account.email, new Date(Date.now() - 2 * DAY)));

		expect((await consentOf(account.id)).optIn).toBe(true);
		expect(crm.upsert).not.toHaveBeenCalled();
	});

	test('unknown addresses and users without consent are acknowledged, not changed', async () => {
		const account = await createUser();

		const response = await deliver([
			unsubscribe('stranger@acme.example'),
			unsubscribe(account.email),
			{ event: 'unsubscribe' }
		]);

		expect(response.status).toBe(200);
		expect(await consentOf(account.id)).toEqual({ optIn: false, changedAt: null });
		expect(crm.upsert).not.toHaveBeenCalled();
	});
});
