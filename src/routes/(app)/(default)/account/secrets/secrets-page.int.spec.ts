import { describe, expect, test, vi } from 'vitest';

import { SECRETS_DEPENDENCY } from '#lib/data/dependencies.ts';
import { invoke, loaded, makeEvent } from '#test/integration/event.ts';
import {
	createSecret,
	createUser,
	createWhiteLabelSite,
	sessionUser
} from '#test/integration/factories.ts';

const { load } = await import('./+page.server');
const { load: whiteLabelLoad } =
	await import('../../../../white-label/[domain]/(default)/account/secrets/+page.server');

describe('account secrets page', () => {
	test('lists the user’s secrets on the main site', async () => {
		const owner = await createUser();
		const created = await createSecret({ userId: owner.id });

		const data = loaded(await invoke(load, { locals: { user: sessionUser(owner) } }));

		expect(data.secrets.map((s: { receiptId: string | null }) => s.receiptId)).toEqual([
			created.receiptId
		]);
	});

	test('lists only the white-label site’s secrets there', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite({ userId: owner.id });
		const onSite = await createSecret({ userId: owner.id, whiteLabelSiteId: site.id });
		await createSecret({ userId: owner.id });

		const data = loaded(
			await invoke(whiteLabelLoad, {
				locals: { user: sessionUser(owner), whiteLabelSite: site }
			})
		);

		expect(data.secrets.map((s: { receiptId: string | null }) => s.receiptId)).toEqual([
			onSite.receiptId
		]);
	});

	test('both lists declare the dependency the secrets card invalidates after a delete', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite({ userId: owner.id });
		const depends = vi.fn();

		await load({
			...makeEvent<Parameters<typeof load>[0]>({ locals: { user: sessionUser(owner) } }).event,
			depends
		});
		await whiteLabelLoad({
			...makeEvent<Parameters<typeof whiteLabelLoad>[0]>({
				locals: { user: sessionUser(owner), whiteLabelSite: site }
			}).event,
			depends
		});

		expect(depends.mock.calls).toEqual([[SECRETS_DEPENDENCY], [SECRETS_DEPENDENCY]]);
	});
});
