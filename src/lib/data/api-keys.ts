// API key scopes and expiration options, shared by the server (issuing and checking keys)
// and the browser (the API keys page). Scope names are stored in `api_key.scopes`: add new
// ones here, never rename one that has been issued.

// --- Scopes ---

export const ApiKeyScope = {
	/** List the key owner's secrets (metadata only, never content). */
	SECRETS_READ: 'secrets:read',
	/** Create secrets and destroy the owner's secrets. */
	SECRETS_WRITE: 'secrets:write',
	/** Read the status and encrypted answer of secret requests the client created. */
	REQUESTS_READ: 'requests:read',
	/** Create and delete secret requests. */
	REQUESTS_WRITE: 'requests:write',
	/** Read the organization's activity log. Organization keys created by an owner only. */
	AUDIT_READ: 'audit:read'
} as const;

export type ApiKeyScope = (typeof ApiKeyScope)[keyof typeof ApiKeyScope];

export const PERSONAL_API_KEY_SCOPES: ApiKeyScope[] = [
	ApiKeyScope.SECRETS_READ,
	ApiKeyScope.SECRETS_WRITE,
	ApiKeyScope.REQUESTS_READ,
	ApiKeyScope.REQUESTS_WRITE
];

// Organization keys act on the organization's white-label site, which has no secret
// list or agent-held requests: only creating secrets and reading the activity log apply.
export const ORGANIZATION_API_KEY_SCOPES: ApiKeyScope[] = [
	ApiKeyScope.SECRETS_WRITE,
	ApiKeyScope.AUDIT_READ
];

export const ALL_API_KEY_SCOPES = [
	...new Set([...PERSONAL_API_KEY_SCOPES, ...ORGANIZATION_API_KEY_SCOPES])
] as ApiKeyScope[];

/** The scopes a key of this kind may hold. */
export const scopesForKeyOwner = (isOrganizationKey: boolean) =>
	isOrganizationKey ? ORGANIZATION_API_KEY_SCOPES : PERSONAL_API_KEY_SCOPES;

/**
 * The scopes a stored key grants. Keys from before scopes existed (`null`) keep the full
 * access they always had: every scope of their kind.
 */
export const effectiveApiKeyScopes = ({
	scopes,
	organizationId
}: {
	scopes: string[] | null;
	organizationId: string | null;
}): ApiKeyScope[] => {
	const allowed = scopesForKeyOwner(!!organizationId);
	if (!scopes) return allowed;
	return allowed.filter((scope) => scopes.includes(scope));
};

// --- Expiration ---

/** Lifetimes offered when creating a key, in days; 0 means the key never expires. */
export const API_KEY_EXPIRATION_DAYS = [30, 90, 365, 0] as const;
export const DEFAULT_API_KEY_EXPIRATION_DAYS = 90;

export type ApiKeyStatus = 'active' | 'expired';

export const apiKeyStatus = (expiresAt: Date | null, now = new Date()): ApiKeyStatus =>
	expiresAt && expiresAt <= now ? 'expired' : 'active';
