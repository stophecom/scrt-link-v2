import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { TierOptions } from '#lib/data/enums.ts';
import { db } from '#lib/server/db/index.ts';
import { whiteLabelSite } from '#lib/server/db/schema.ts';
import { invoke } from '#test/integration/event.ts';
import {
	createUser,
	createWhiteLabelSite,
	sessionUser,
	type User
} from '#test/integration/factories.ts';

vi.mock('#lib/server/stripe.ts', () => ({ default: {} }));
vi.mock('#lib/domains.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/domains.ts')>()),
	addDomainToVercel: vi.fn(async () => ({})),
	removeDomainFromVercelProject: vi.fn(async () => ({}))
}));

const { saveWhiteLabelDomain } = await import('./actions');
const { addDomainToVercel, removeDomainFromVercelProject } = await import('#lib/domains.ts');

const whiteLabelUser = () => createUser({ subscriptionTier: TierOptions.SECRET_SERVICE });

const saveDomain = async (actor: User, customDomain: string) =>
	(await invoke(saveWhiteLabelDomain, {
		superform: { name: 'Tenant', customDomain },
		locals: { user: sessionUser(actor), effectiveTier: TierOptions.SECRET_SERVICE }
	})) as { status?: number };

const domainOf = async (userId: string) =>
	(await db.select().from(whiteLabelSite).where(eq(whiteLabelSite.userId, userId)))[0]
		?.customDomain;

beforeEach(() => {
	vi.mocked(addDomainToVercel).mockReset().mockResolvedValue({});
	vi.mocked(removeDomainFromVercelProject).mockReset().mockResolvedValue({});
});

describe('saving a white-label domain', () => {
	test.each(['scrt.link', 'SCRT.LINK', 'www.scrt.link', 'dev.scrt.link', 'foo.vercel.app'])(
		'refuses the app own host %s',
		async (domain) => {
			const actor = await whiteLabelUser();

			expect((await saveDomain(actor, domain)).status).toBe(405);
			expect(addDomainToVercel).not.toHaveBeenCalled();
			expect(await domainOf(actor.id)).toBeUndefined();
		}
	);

	test("refuses another tenant's domain in different case, without touching Vercel", async () => {
		const other = await whiteLabelUser();
		await createWhiteLabelSite({ userId: other.id, customDomain: 'tenant.example.test' });
		const actor = await whiteLabelUser();
		await createWhiteLabelSite({ userId: actor.id, customDomain: 'mine.example.test' });

		expect((await saveDomain(actor, 'Tenant.Example.Test')).status).toBe(409);
		expect(addDomainToVercel).not.toHaveBeenCalled();
		expect(removeDomainFromVercelProject).not.toHaveBeenCalled();
		expect(await domainOf(actor.id)).toBe('mine.example.test');
	});

	test('keeps the old domain when Vercel refuses the new one', async () => {
		const actor = await whiteLabelUser();
		await createWhiteLabelSite({ userId: actor.id, customDomain: 'mine.example.test' });
		vi.mocked(addDomainToVercel).mockResolvedValue({ error: { code: 'domain_already_in_use' } });

		expect((await saveDomain(actor, 'taken.example.test')).status).toBe(409);
		expect(removeDomainFromVercelProject).not.toHaveBeenCalled();
		expect(await domainOf(actor.id)).toBe('mine.example.test');
	});

	test('keeps the old domain when the Vercel request fails', async () => {
		const actor = await whiteLabelUser();
		await createWhiteLabelSite({ userId: actor.id, customDomain: 'mine.example.test' });
		vi.mocked(addDomainToVercel).mockRejectedValue(new Error('network'));

		expect((await saveDomain(actor, 'new.example.test')).status).toBeGreaterThanOrEqual(400);
		expect(removeDomainFromVercelProject).not.toHaveBeenCalled();
		expect(await domainOf(actor.id)).toBe('mine.example.test');
	});

	test('switches domains: saves the new one lowercased, then removes the old one', async () => {
		const actor = await whiteLabelUser();
		await createWhiteLabelSite({ userId: actor.id, customDomain: 'mine.example.test' });

		expect((await saveDomain(actor, 'New.Example.Test')).status).toBeUndefined();
		expect(await domainOf(actor.id)).toBe('new.example.test');
		expect(addDomainToVercel).toHaveBeenCalledWith('new.example.test');
		expect(removeDomainFromVercelProject).toHaveBeenCalledWith('mine.example.test');
	});

	test('re-saving the same domain does not remove it', async () => {
		const actor = await whiteLabelUser();
		await createWhiteLabelSite({ userId: actor.id, customDomain: 'mine.example.test' });

		expect((await saveDomain(actor, 'mine.example.test')).status).toBeUndefined();
		expect(removeDomainFromVercelProject).not.toHaveBeenCalled();
	});
});
