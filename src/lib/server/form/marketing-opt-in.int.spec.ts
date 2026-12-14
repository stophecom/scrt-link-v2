import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import type { CrmContact } from '#lib/server/email/types.ts';
import { invoke } from '#test/integration/event.ts';
import { createUser, sessionUser, type User } from '#test/integration/factories.ts';

const crm = vi.hoisted(() => ({
	configured: true,
	upsert: vi.fn<(contact: CrmContact) => Promise<void>>(async () => {}),
	delete: vi.fn(async () => {}),
	import: vi.fn(async () => {}),
	defineAttributes: vi.fn(async () => {})
}));
vi.mock('#lib/server/email/index.ts', () => ({ getAudiences: () => crm }));

const { saveUser, saveWelcomeProfile, setMarketingOptIn } = await import('./actions');

beforeEach(() => crm.upsert.mockClear());

const consentOf = async (userId: string) => {
	const [row] = await db
		.select({ optIn: user.marketingOptIn, changedAt: user.marketingOptInChangedAt })
		.from(user)
		.where(eq(user.id, userId));
	return row;
};

// Re-read the user, as the next request's session would.
const signedIn = async (account: User) =>
	sessionUser((await db.select().from(user).where(eq(user.id, account.id)))[0]);

describe('marketing opt-in', () => {
	test('is off for a new account', async () => {
		const account = await createUser();
		expect(await consentOf(account.id)).toEqual({ optIn: false, changedAt: null });
	});

	test('Settings: subscribing records when and moves the contact to the newsletter', async () => {
		const account = await createUser();

		await invoke(setMarketingOptIn, {
			superform: { marketingOptIn: true },
			locals: { user: await signedIn(account) }
		});

		const consent = await consentOf(account.id);
		expect(consent.optIn).toBe(true);
		expect(consent.changedAt).toBeInstanceOf(Date);
		// Opting in lifts an unsubscribe made from an email; opting out does not touch it.
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ newsletter: true, resubscribe: true })
		);

		await invoke(setMarketingOptIn, {
			superform: { marketingOptIn: false },
			locals: { user: await signedIn(account) }
		});
		expect((await consentOf(account.id)).optIn).toBe(false);
		expect(crm.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ newsletter: false }));
		expect(crm.upsert.mock.lastCall?.[0]).not.toHaveProperty('resubscribe');
	});

	test('Settings: saving the current value changes nothing', async () => {
		const account = await createUser();

		await invoke(setMarketingOptIn, {
			superform: { marketingOptIn: false },
			locals: { user: await signedIn(account) }
		});

		expect(await consentOf(account.id)).toEqual({ optIn: false, changedAt: null });
		expect(crm.upsert).not.toHaveBeenCalled();
	});

	test('welcome wizard: a checked box subscribes, an unchecked one does not', async () => {
		const checked = await createUser();
		await invoke(saveWelcomeProfile, {
			form: { name: 'Jane Doe', marketingOptIn: 'on' },
			locals: { user: await signedIn(checked) }
		});
		expect((await consentOf(checked.id)).optIn).toBe(true);
		expect(crm.upsert).toHaveBeenLastCalledWith(
			expect.objectContaining({ newsletter: true, resubscribe: true })
		);

		const unchecked = await createUser();
		await invoke(saveWelcomeProfile, {
			form: { name: 'John Doe' },
			locals: { user: await signedIn(unchecked) }
		});
		expect(await consentOf(unchecked.id)).toEqual({ optIn: false, changedAt: null });
		expect(crm.upsert.mock.lastCall?.[0]).not.toHaveProperty('resubscribe');
	});

	test('the profile form leaves consent alone', async () => {
		const account = await createUser({ marketingOptIn: true });

		await invoke(saveUser, {
			form: { name: 'Jane Doe' },
			locals: { user: await signedIn(account) }
		});

		expect((await consentOf(account.id)).optIn).toBe(true);
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ attributes: expect.objectContaining({ FIRSTNAME: 'Jane Doe' }) })
		);
	});
});
