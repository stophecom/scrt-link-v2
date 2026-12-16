// Names of the platform usage metrics counted in `usage_counter` (see
// #lib/server/usage). Shared by the recording side and the admin Stats page.
// Stored as text: add new names here, never rename one that has been recorded.

export const UsageMetric = {
	/** A secret link was created. Dimension: secret type. */
	SECRET_CREATED: 'secret.created',
	/** Where a secret was created. Dimension: UsageChannel. */
	SECRET_CREATED_VIA: 'secret.created_via',
	/** A secret reached its view limit (fully retrieved). */
	SECRET_RETRIEVED: 'secret.retrieved',
	SECRET_REQUEST_CREATED: 'secret_request.created',
	SECRET_REQUEST_RESPONDED: 'secret_request.responded',
	/** A new account. Dimension: `email` or `google`. */
	USER_SIGNED_UP: 'user.signed_up',
	/** A completed sign-in (after the second factor, if any). */
	USER_SIGNED_IN: 'user.signed_in',
	/** A transactional email handed to the provider. Dimension: `sent` or `failed`. */
	EMAIL: 'email.delivery',
	/** A request refused by the rate limiter. Dimension: the limiter that fired. */
	RATE_LIMITED: 'request.rate_limited'
} as const;

export type UsageMetric = (typeof UsageMetric)[keyof typeof UsageMetric];

export const UsageChannel = {
	WEB: 'web',
	API: 'api',
	MCP: 'mcp',
	WHITE_LABEL: 'white_label'
} as const;

export type UsageChannel = (typeof UsageChannel)[keyof typeof UsageChannel];
