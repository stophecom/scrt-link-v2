import { describe, expect, test } from 'vitest';

import { createSecret, createUser, createWhiteLabelSite } from '#test/integration/factories.ts';

import { fetchSecrets } from './secrets';

describe('fetchSecrets', () => {
	test('lists the user’s own secrets, newest expiry first, without the encrypted payload', async () => {
		const owner = await createUser();
		const other = await createUser();
		const later = await createSecret({
			userId: owner.id,
			publicNote: 'later',
			expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000)
		});
		const sooner = await createSecret({ userId: owner.id, publicNote: 'sooner' });
		await createSecret({ userId: other.id });

		const secrets = await fetchSecrets({ userId: owner.id });

		expect(secrets).toEqual([
			{
				receiptId: later.receiptId,
				expiresAt: later.expiresAt,
				retrievedAt: null,
				publicNote: 'later',
				destroyed: false
			},
			{
				receiptId: sooner.receiptId,
				expiresAt: sooner.expiresAt,
				retrievedAt: null,
				publicNote: 'sooner',
				destroyed: false
			}
		]);
	});

	test('marks a secret whose payload is gone as destroyed', async () => {
		const owner = await createUser();
		await createSecret({ userId: owner.id, meta: null, content: null, retrievedAt: new Date() });

		const [listed] = await fetchSecrets({ userId: owner.id });

		expect(listed.destroyed).toBe(true);
	});

	test('keeps white-label secrets apart from the main site', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite({ userId: owner.id });
		const onSite = await createSecret({ userId: owner.id, whiteLabelSiteId: site.id });
		const onMain = await createSecret({ userId: owner.id });

		expect((await fetchSecrets({ userId: owner.id })).map((s) => s.receiptId)).toEqual([
			onMain.receiptId
		]);
		expect(
			(await fetchSecrets({ userId: owner.id, whiteLabelSiteId: site.id })).map((s) => s.receiptId)
		).toEqual([onSite.receiptId]);
	});
});
