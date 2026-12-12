import { SecretType } from '#lib/data/enums.ts';
import { defaultExpiresIn } from '#lib/data/secretSettings.ts';

// Shared by server and client: keep this module free of server-only imports.

type SecretTypeLimits = Partial<Record<SecretType, number | boolean>>;

/**
 * Whether a secret of `secretType` may be created under the given plan limits
 * and, on a white-label site, the types that site enabled.
 *
 * The declared type is client-controlled (the real type lives in the encrypted
 * meta), so this keeps the honest path honest; it is not what stops a redirect
 * on a white-label host — see `isRedirectAllowed` and `isSecretServedFrom`.
 */
export const isSecretTypeAllowed = ({
	secretType,
	limits,
	enabledSecretTypes
}: {
	secretType: SecretType;
	limits: SecretTypeLimits;
	enabledSecretTypes?: SecretType[] | null;
}): boolean => {
	if (enabledSecretTypes && !enabledSecretTypes.includes(secretType)) {
		return false;
	}

	// Plan limits are either a capability flag or a size/length cap; `false` or a
	// missing entry means the type is not available on this plan.
	return Boolean(limits[secretType]);
};

/**
 * A secret is bound to the origin it was created on: a white-label site's secrets
 * are served only on that site, and the main app's only on the main app. Without
 * this, any secret can be opened through any tenant's /s page — and rendered, or
 * followed as a redirect, under that tenant's trusted domain.
 */
export const isSecretServedFrom = (
	secretWhiteLabelSiteId: string | null | undefined,
	requestWhiteLabelSiteId: string | null | undefined
): boolean => (secretWhiteLabelSiteId ?? null) === (requestWhiteLabelSiteId ?? null);

/**
 * Returns the URL to navigate to for a redirect secret, or null when it must not
 * be followed. Only absolute http(s) URLs qualify: anything else (javascript:,
 * data:, relative paths) is shown as text instead.
 */
export const getSafeRedirectUrl = (value: string): string | null => {
	try {
		const url = new URL(value.trim());

		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
};

/**
 * Whether the reveal page may follow a redirect secret. On a white-label site the
 * tenant must have enabled the redirect type; the main app always allows it.
 */
export const isRedirectAllowed = (enabledSecretTypes?: SecretType[] | null): boolean =>
	!enabledSecretTypes || enabledSecretTypes.includes(SecretType.REDIRECT);

type SecretOptionLimits = {
	passwordAllowed: boolean;
	expirationOptions: number[];
	maxViewLimit: number;
};

/**
 * Which plan limit, if any, a secret's options exceed. Mirrors what the create
 * form offers, so a direct POST can't unlock options the UI withholds. Plans
 * without expiry options still submit the form's default expiry.
 */
export const exceededSecretOptionLimit = (
	limits: SecretOptionLimits,
	{ password, expiresIn, viewLimit }: { password?: string; expiresIn: number; viewLimit: number }
): 'password' | 'expiresIn' | 'viewLimit' | null => {
	if (password && !limits.passwordAllowed) return 'password';
	if (expiresIn !== defaultExpiresIn && !limits.expirationOptions.includes(expiresIn)) {
		return 'expiresIn';
	}
	if (viewLimit > limits.maxViewLimit) return 'viewLimit';
	return null;
};
