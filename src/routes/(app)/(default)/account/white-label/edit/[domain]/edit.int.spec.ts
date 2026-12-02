import { isHttpError } from '@sveltejs/kit';
import { describe, expect, test } from 'vitest';

import { MembershipRole } from '$lib/data/enums';

import { makeEvent } from '../../../../../../../test/integration/event';
import {
	createOrganization,
	createUser,
	createWhiteLabelSite
} from '../../../../../../../test/integration/factories';

const { load } = await import('./+page.server');

type User = Awaited<ReturnType<typeof createUser>>;

const loadEditor = async (user: User, domain: string) => {
	const { event } = makeEvent({ params: { domain }, locals: { user } as never });
	try {
		return await load(event as never);
	} catch (e) {
		if (isHttpError(e)) return e;
		throw e;
	}
};

const isDenied = (result: unknown) =>
	isHttpError(result) && (result.status === 403 || result.status === 404);

describe('white-label editor load', () => {
	test("a signed-in stranger can't read another user's site configuration", async () => {
		const owner = await createUser();
		const stranger = await createUser();
		const site = await createWhiteLabelSite({ userId: owner.id });

		expect(isDenied(await loadEditor(stranger, site.customDomain!))).toBe(true);
	});

	test("a plain member can't read their organization's site configuration", async () => {
		const owner = await createUser();
		const member = await createUser();
		const org = await createOrganization([
			{ userId: owner.id, role: MembershipRole.OWNER },
			{ userId: member.id, role: MembershipRole.MEMBER }
		]);
		const site = await createWhiteLabelSite({ organizationId: org.id });

		expect(isDenied(await loadEditor(member, site.customDomain!))).toBe(true);
	});

	test('the owner of a personal site can open the editor', async () => {
		const owner = await createUser();
		const site = await createWhiteLabelSite({ userId: owner.id });

		const result = await loadEditor(owner, site.customDomain!);

		expect(result).toMatchObject({ domain: site.customDomain });
	});

	test('an admin of the owning organization can open the editor', async () => {
		const admin = await createUser();
		const org = await createOrganization([{ userId: admin.id, role: MembershipRole.ADMIN }]);
		const site = await createWhiteLabelSite({ organizationId: org.id });

		const result = await loadEditor(admin, site.customDomain!);

		expect(result).toMatchObject({ domain: site.customDomain });
	});
});
