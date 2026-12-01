import { beforeEach, describe, expect, test, vi } from 'vitest';

// The module pulls in Drizzle/env at import time; neither is needed for the
// access rules under test.
vi.mock('./db', () => ({ db: {} }));

const getMembersByOrganizationId = vi.fn();
vi.mock('./organization', () => ({
	getMembersByOrganizationId: (...args: unknown[]) => getMembersByOrganizationId(...args)
}));

const { isUserAllowedOnWhiteLabelSite } = await import('./whiteLabelSite');

const OWNER = 'user-owner';
const MEMBER = 'user-member';
const OUTSIDER = 'user-outsider';

beforeEach(() => {
	getMembersByOrganizationId.mockReset();
	getMembersByOrganizationId.mockResolvedValue([{ userId: MEMBER }]);
});

describe('isUserAllowedOnWhiteLabelSite', () => {
	test('fails closed for an unknown site', async () => {
		expect(await isUserAllowedOnWhiteLabelSite(null, OWNER)).toBe(false);
		expect(await isUserAllowedOnWhiteLabelSite(undefined, OWNER)).toBe(false);
	});

	test('allows the personal owner', async () => {
		const site = { userId: OWNER, organizationId: null };

		expect(await isUserAllowedOnWhiteLabelSite(site, OWNER)).toBe(true);
	});

	test('rejects everyone else on a personal site', async () => {
		const site = { userId: OWNER, organizationId: null };

		expect(await isUserAllowedOnWhiteLabelSite(site, OUTSIDER)).toBe(false);
	});

	test('allows a member of the assigned organization', async () => {
		const site = { userId: null, organizationId: 'org-1' };

		expect(await isUserAllowedOnWhiteLabelSite(site, MEMBER)).toBe(true);
	});

	test('rejects a non-member — the core of the invitation-bypass fix', async () => {
		const site = { userId: null, organizationId: 'org-1' };

		expect(await isUserAllowedOnWhiteLabelSite(site, OUTSIDER)).toBe(false);
	});

	test('rejects everyone when no organization is assigned', async () => {
		const site = { userId: null, organizationId: null };

		expect(await isUserAllowedOnWhiteLabelSite(site, OUTSIDER)).toBe(false);
		expect(getMembersByOrganizationId).not.toHaveBeenCalled();
	});
});
