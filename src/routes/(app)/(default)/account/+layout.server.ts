import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { m } from '#lib/paraglide/messages.js';
import { getOrganizationsByUserId } from '#lib/server/organization.ts';
import { getWhiteLabelSitesForUser } from '#lib/server/whiteLabelSite.ts';
import {
	inviteOrganizationMemberFormSchema,
	organizationFormSchema,
	welcomeUserFormSchema
} from '#lib/validators/formSchemas.ts';

import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const user = locals.user!;

	// Both run on every account page: query them in parallel, not one after the other.
	const [userOrganizations, whiteLabelSites] = await Promise.all([
		getOrganizationsByUserId(user.id),
		getWhiteLabelSitesForUser(user.id)
	]);

	// Allow organization regardless of role. Limits currently restrict to 1 organization.
	const userOrganization = userOrganizations[0];

	// The organization's site when the user has an organization, otherwise their own.
	const whiteLabel = userOrganization
		? (whiteLabelSites.find((site) => site.organizationId === userOrganization.id) ?? null)
		: whiteLabelSites.find((site) => site.userId === user.id);

	// One-time welcome wizard for freshly created accounts. The flag is set at account
	// creation and consumed the first time this overlay renders (see welcome-wizard.svelte).
	const showWelcomeWizard = user.preferences?.showWelcomeWizard === true;
	const welcomeForms = showWelcomeWizard
		? {
				// Prefill the name if we already have one (e.g. from Google sign-up).
				// `errors: false` so an empty/missing name doesn't show a validation error
				// before the user has typed anything.
				welcomeUserForm: await superValidate(
					{ name: user.name ?? '', marketingOptIn: user.marketingOptIn },
					zod4(welcomeUserFormSchema()),
					{
						id: 'welcome-user',
						errors: false
					}
				),
				welcomeOrganizationForm: await superValidate(zod4(organizationFormSchema()), {
					id: 'welcome-organization'
				}),
				welcomeInviteForm: await superValidate(zod4(inviteOrganizationMemberFormSchema()), {
					id: 'welcome-invite'
				})
			}
		: {};

	// One-time newsletter prompt for users never asked (accounts from before the wizard
	// asked). Not alongside the wizard, which asks itself.
	const showMarketingPrompt =
		!showWelcomeWizard && !user.marketingOptIn && user.marketingPromptedAt === null;

	return {
		user: user,
		userOrganization: userOrganization,
		userOrganizations,
		whiteLabelDomain: whiteLabel?.customDomain,
		whiteLabel: whiteLabel,
		isPersistentHeader: true,
		headerBreadcrumb: m.novel_proud_anaconda_zoom(),
		showWelcomeWizard,
		showMarketingPrompt,
		...welcomeForms
	};
};
