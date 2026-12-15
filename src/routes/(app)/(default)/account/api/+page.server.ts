import { MAX_API_KEYS_PER_ORGANIZATION, MAX_API_KEYS_PER_USER } from '#lib/constants.ts';
import {
	ApiKeyScope,
	ORGANIZATION_API_KEY_SCOPES,
	PERSONAL_API_KEY_SCOPES
} from '#lib/data/api-keys.ts';
import { MembershipRole } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	type ApiKeyListItem,
	listOrganizationApiKeys,
	listPersonalApiKeys
} from '#lib/server/api-keys.ts';
import { createAPIToken, revokeAPIToken } from '#lib/server/form/actions.ts';
import { apiKeyFormValidator } from '#lib/server/form/validators.ts';
import { getOrganizationById, getOrganizationsByUserId } from '#lib/server/organization.ts';
import { getWhiteLabelSiteByOrgId } from '#lib/server/whiteLabelSite.ts';
import { PERSONAL_API_KEY_OWNER } from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

/** Who a key can belong to: the user, or an organization they own or administer. */
export type ApiKeyOwner = {
	/** PERSONAL_API_KEY_OWNER or the organization id: the form's `owner` value. */
	id: string;
	name: string;
	organizationId: string | null;
	/** The owner's plan includes API access, so keys can be created for it. */
	hasApiAccess: boolean;
	/** The scopes this user may grant on keys of this owner. */
	grantableScopes: ApiKeyScope[];
	/** Most usable (not revoked, not expired) keys this owner may have. */
	keyLimit: number;
	/** Organization keys work only on this domain (null: none set up yet). */
	whiteLabelDomain: string | null;
	keys: ApiKeyListItem[];
};

// All of a user's API keys in one place: personal keys, and the keys of each organization
// they own or administer. Organization keys are shared: every owner and admin sees and can
// revoke all of them, whoever created them.
export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const managedOrganizations = (await getOrganizationsByUserId(user.id)).filter(
		(org) => org.role === MembershipRole.OWNER || org.role === MembershipRole.ADMIN
	);

	const [personalKeys, organizationOwners] = await Promise.all([
		listPersonalApiKeys(user.id),
		Promise.all(
			managedOrganizations.map(async (org): Promise<ApiKeyOwner> => {
				const [details, whiteLabel, keys] = await Promise.all([
					getOrganizationById({ organizationId: org.id }),
					getWhiteLabelSiteByOrgId(org.id),
					listOrganizationApiKeys(org.id)
				]);
				return {
					id: org.id,
					name: org.name,
					organizationId: org.id,
					// Organization keys are gated on the organization's own plan, not the member's.
					hasApiAccess: getUserPlanLimits(details?.subscriptionTier).apiAccess,
					// Only owners may read the activity log (see api/v1/events).
					grantableScopes:
						org.role === MembershipRole.OWNER
							? ORGANIZATION_API_KEY_SCOPES
							: ORGANIZATION_API_KEY_SCOPES.filter((scope) => scope !== ApiKeyScope.AUDIT_READ),
					keyLimit: MAX_API_KEYS_PER_ORGANIZATION,
					whiteLabelDomain: whiteLabel?.customDomain ?? null,
					keys
				};
			})
		)
	]);

	const owners: ApiKeyOwner[] = [
		{
			id: PERSONAL_API_KEY_OWNER,
			name: m.api_key_owner_personal(),
			organizationId: null,
			hasApiAccess: getUserPlanLimits(locals.effectiveTier).apiAccess,
			grantableScopes: PERSONAL_API_KEY_SCOPES,
			keyLimit: MAX_API_KEYS_PER_USER,
			whiteLabelDomain: null,
			keys: personalKeys
		},
		...organizationOwners
	];

	// `?owner=<organization id>` (the organization's API tab) preselects that organization.
	const requestedOwner = url.searchParams.get('owner');
	const preselectedOwner =
		owners.find((owner) => owner.id === requestedOwner && owner.hasApiAccess) ??
		owners.find((owner) => owner.hasApiAccess);

	return {
		user,
		owners,
		apiKeyForm: await apiKeyFormValidator(preselectedOwner?.id),
		pageTitle: m.super_funny_jackal_pause()
	};
};

export const actions: Actions = {
	createAPIToken,
	revokeAPIToken
};
