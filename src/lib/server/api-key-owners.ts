// Who an API key can belong to, as the API keys pages show it (server only): the user
// (Account → API Keys) or an organization they own or administer (the organization's
// API Keys tab). Both pages share the key table and create dialog.

import { MAX_API_KEYS_PER_ORGANIZATION, MAX_API_KEYS_PER_USER } from '#lib/constants.ts';
import {
	ApiKeyScope,
	ORGANIZATION_API_KEY_SCOPES,
	PERSONAL_API_KEY_SCOPES
} from '#lib/data/api-keys.ts';
import { MembershipRole, type TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { m } from '#lib/paraglide/messages.js';
import { PERSONAL_API_KEY_OWNER } from '#lib/validators/formSchemas.ts';

import { type ApiKeyListItem, listOrganizationApiKeys, listPersonalApiKeys } from './api-keys';
import { getWhiteLabelSiteByOrgId } from './whiteLabelSite';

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

// --- Owners ---

/** The user's own keys, gated on their effective plan (an organization's plan counts). */
export const personalApiKeyOwner = async (
	userId: string,
	effectiveTier: TierOptions | null | undefined
): Promise<ApiKeyOwner> => ({
	id: PERSONAL_API_KEY_OWNER,
	name: m.api_key_owner_personal(),
	organizationId: null,
	hasApiAccess: getUserPlanLimits(effectiveTier).apiAccess,
	grantableScopes: PERSONAL_API_KEY_SCOPES,
	keyLimit: MAX_API_KEYS_PER_USER,
	whiteLabelDomain: null,
	keys: await listPersonalApiKeys(userId)
});

/**
 * An organization's keys, for one of its owners or admins. Every owner and admin sees and
 * can revoke all of them, whoever created them.
 */
export const organizationApiKeyOwner = async (
	org: { id: string; name: string; subscriptionTier: TierOptions | null },
	role: MembershipRole
): Promise<ApiKeyOwner> => {
	const [whiteLabel, keys] = await Promise.all([
		getWhiteLabelSiteByOrgId(org.id),
		listOrganizationApiKeys(org.id)
	]);
	return {
		id: org.id,
		name: org.name,
		organizationId: org.id,
		// Organization keys are gated on the organization's own plan, not the member's.
		hasApiAccess: getUserPlanLimits(org.subscriptionTier).apiAccess,
		// Only owners may read the activity log (see api/v1/events).
		grantableScopes:
			role === MembershipRole.OWNER
				? ORGANIZATION_API_KEY_SCOPES
				: ORGANIZATION_API_KEY_SCOPES.filter((scope) => scope !== ApiKeyScope.AUDIT_READ),
		keyLimit: MAX_API_KEYS_PER_ORGANIZATION,
		whiteLabelDomain: whiteLabel?.customDomain ?? null,
		keys
	};
};
