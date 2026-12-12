import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import type { CrmContact } from '#lib/server/email/types.ts';
import { invoke, loaded } from '#test/integration/event.ts';
import { createUser, sessionUser, type User } from '#test/integration/factories.ts';

const crm = vi.hoisted(() => ({
	configured: true,
	upsert: vi.fn<(contact: CrmContact) => Promise<void>>(async () => {}),
	delete: vi.fn(async () => {}),
	import: vi.fn(async () => {}),
	defineAttributes: vi.fn(async () => {})
}));
vi.mock('#lib/server/email/index.ts', () => ({ getAudiences: () => crm }));

const { load } = await import('./+layout.server');
const { actions } = await import('./+page.server');
const { dismissWelcomeWizard, setMarketingOptIn } = await import('#lib/server/form/actions.ts');

beforeEach(() => crm.upsert.mockClear());

// Re-read the user, as the next request's session would.
const signedIn = async (account: User) =>
	sessionUser((await db.select().from(user).where(eq(user.id, account.id)))[0]);

const promptShownTo = async (account: User) =>
	loaded(await invoke(load, { locals: { user: await signedIn(account) } })).showMarketingPrompt;

const answer = async (account: User, marketingOptIn?: 'true' | 'false') =>
	invoke(actions.answerMarketingPrompt, {
		form: marketingOptIn ? { marketingOptIn } : {},
		locals: { user: await signedIn(account) }
	});

const stateOf = async (account: User) => {
	const [row] = await db
		.select({ optIn: user.marketingOptIn, promptedAt: user.marketingPromptedAt })
		.from(user)
		.where(eq(user.id, account.id));
	return row;
};

describe('marketing prompt', () => {
	test('shows to a user never asked', async () => {
		expect(await promptShownTo(await createUser())).toBe(true);
	});

	test('not to subscribers, users already asked, or alongside the welcome wizard', async () => {
		expect(await promptShownTo(await createUser({ marketingOptIn: true }))).toBe(false);
		expect(await promptShownTo(await createUser({ marketingPromptedAt: new Date() }))).toBe(false);
		expect(
			await promptShownTo(await createUser({ preferences: { showWelcomeWizard: true } }))
		).toBe(false);
	});

	test('"yes" subscribes, syncs the contact and is not asked again', async () => {
		const account = await createUser();

		const result = await answer(account, 'true');

		expect(result).toEqual({ marketingOptIn: true });
		expect(await stateOf(account)).toEqual({ optIn: true, promptedAt: expect.any(Date) });
		// Lifts an unsubscribe made from an email, if any.
		expect(crm.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ newsletter: true, resubscribe: true })
		);
		expect(await promptShownTo(account)).toBe(false);
	});

	test('"no" and closing the dialog only record that we asked', async () => {
		for (const reply of ['false', undefined] as const) {
			const account = await createUser();

			await answer(account, reply);

			expect(await stateOf(account)).toEqual({ optIn: false, promptedAt: expect.any(Date) });
			expect(await promptShownTo(account)).toBe(false);
		}
		expect(crm.upsert).not.toHaveBeenCalled();
	});

	test('the welcome wizard and Settings count as asking', async () => {
		const wizard = await createUser({ preferences: { showWelcomeWizard: true } });
		await invoke(dismissWelcomeWizard, { locals: { user: await signedIn(wizard) } });
		expect(await promptShownTo(wizard)).toBe(false);

		const settings = await createUser();
		await invoke(setMarketingOptIn, {
			superform: { marketingOptIn: false },
			locals: { user: await signedIn(settings) }
		});
		expect(await promptShownTo(settings)).toBe(false);
	});
});
