import { error } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { SecretType } from '#lib/data/enums.ts';
import { DEFAULT_LOCALE, redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { saveWhiteLabelDomain, saveWhiteLabelMeta } from '#lib/server/form/actions.ts';
import { getWhiteLabelSiteByOrgId, getWhiteLabelSiteByUserId } from '#lib/server/whiteLabelSite.ts';
import { whiteLabelDomainSchema, whiteLabelMetaSchema } from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const user = locals.user;
	if (!user) return redirectLocalized(307, '/signup');

	const { org, isOrgOwner, isOrgAdmin } = await parent();
	if (!isOrgOwner && !isOrgAdmin)
		return error(403, 'Only org owners and admins can manage the white-label site.');

	// Prefer the site linked to this org; fall back to the creator's personal site
	// (for orgs whose site was created before the organizationId FK was in use).
	const whiteLabel =
		(await getWhiteLabelSiteByOrgId(org.id)) ?? (await getWhiteLabelSiteByUserId(user.id));

	const whiteLabelDomainForm = await superValidate(
		{
			name: whiteLabel?.name || org.name,
			customDomain: whiteLabel?.customDomain || '',
			organizationId: org.id
		},
		zod4(whiteLabelDomainSchema())
	);

	const whiteLabelForm = await superValidate(
		{
			organizationId: whiteLabel?.organizationId || org.id,
			isPrivate: whiteLabel?.private || false,
			locale: whiteLabel?.locale || DEFAULT_LOCALE,
			enabledSecretTypes: whiteLabel?.enabledSecretTypes || [SecretType.TEXT, SecretType.FILE],
			enableSecretRequests: whiteLabel?.enableSecretRequests || false
		},
		zod4(whiteLabelMetaSchema())
	);

	return {
		user,
		whiteLabelDomain: whiteLabel?.customDomain,
		whiteLabel,
		whiteLabelDomainForm,
		whiteLabelForm,
		pageTitle: m.bold_slim_ram_roam()
	};
};

export const actions: Actions = {
	saveWhiteLabelDomain,
	saveWhiteLabelMeta
};
