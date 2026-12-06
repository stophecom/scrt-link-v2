import { fail } from '@sveltejs/kit';

import {
	getActiveSubscriptions,
	getAdoptionRates,
	getApiKeyStats,
	getGlobalStats,
	getOrganizationsByTier,
	getOrganizationSizes,
	getRecentSignups,
	getSecretCounts,
	getSecretRequestStats,
	getTopUsersBySecrets,
	getTotalOrganizations,
	getTotalUsers,
	getUsersByTier,
	getUserSignupsByMonth,
	getWhiteLabelStats
} from '$lib/server/analytics';
import { backfillContacts } from '$lib/server/crm';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const [
		totalUsers,
		usersByTier,
		userSignups,
		recentSignups,
		adoptionRates,
		globalStats,
		topUsers,
		secretCounts,
		secretRequestStats,
		totalOrganizations,
		organizationSizes,
		organizationsByTier,
		activeSubscriptions,
		apiKeyStats,
		whiteLabelStats
	] = await Promise.all([
		getTotalUsers(),
		getUsersByTier(),
		getUserSignupsByMonth(),
		getRecentSignups(10),
		getAdoptionRates(),
		getGlobalStats(),
		getTopUsersBySecrets(10),
		getSecretCounts(),
		getSecretRequestStats(),
		getTotalOrganizations(),
		getOrganizationSizes(),
		getOrganizationsByTier(),
		getActiveSubscriptions(),
		getApiKeyStats(),
		getWhiteLabelStats()
	]);

	return {
		pageTitle: 'Admin',
		totalUsers,
		usersByTier,
		userSignups,
		recentSignups,
		adoptionRates,
		globalStats,
		topUsers,
		secretCounts,
		secretRequestStats,
		totalOrganizations,
		organizationSizes,
		organizationsByTier,
		activeSubscriptions,
		apiKeyStats,
		whiteLabelStats
	};
};

export const actions: Actions = {
	// Pushes every user to the CRM (Brevo) with current attributes. Safe to repeat.
	syncCrm: async ({ locals }) => {
		// The guard covers page loads; check actions here too.
		if (locals.user?.role !== 'admin') return fail(403, { crmSync: { error: 'Admins only.' } });
		try {
			const imported = await backfillContacts();
			return { crmSync: { imported } };
		} catch (error) {
			console.error('[crm] backfill failed', error);
			return fail(500, {
				crmSync: { error: error instanceof Error ? error.message : 'CRM sync failed.' }
			});
		}
	}
};
