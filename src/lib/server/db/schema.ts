import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	serial,
	smallint,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core';

import {
	InviteStatus,
	MembershipRole,
	ReadReceiptOptions,
	Role,
	SecretType,
	TierOptions
} from '../../data/enums';

/** utm_* parameters of the visit in which an account was created (see `user.signupAttribution`). */
export type SignupAttribution = {
	source: string;
	medium?: string;
	campaign?: string;
	term?: string;
};

export const subscriptionTier = pgEnum('subscription_tier', [
	TierOptions.CONFIDENTIAL,
	TierOptions.SECRET,
	TierOptions.TOP_SECRET,
	TierOptions.SECRET_SERVICE,
	TierOptions.TOP_SECRET_SERVICE
]);

export const role = pgEnum('role', [Role.USER, Role.ADMIN]);

export const user = pgTable('user', {
	id: uuid('id').defaultRandom().primaryKey(),
	email: text('email').notNull().unique(),
	passwordHash: text('password_hash'),
	// Auth scheme version. 1 = legacy hash of the plaintext password (pre zero-knowledge fix).
	// 2 = hash of the client-derived auth verifier (plaintext password never reaches the server).
	// Legacy rows are migrated to 2 lazily on their next successful login.
	authVersion: integer('auth_version').notNull().default(1),
	name: text('name'),
	picture: text('picture'),
	googleId: text('google_id'),
	stripeCustomerId: text('stripe_customer_id'),
	role: role().default(Role.USER),
	subscriptionTier: subscriptionTier().default(TierOptions.CONFIDENTIAL),
	preferences: jsonb('preferences'),
	emailVerified: boolean('email_verified'),
	encryptionEnabled: boolean('encryption_enabled').default(false),
	lastLoginAt: timestamp('last_login_at', { mode: 'date' }),
	// Consent to marketing email (newsletter, offers), given in the welcome wizard or
	// Settings. Product and account email does not depend on it. The timestamp is
	// when it was last changed, as a record of consent.
	marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
	marketingOptInChangedAt: timestamp('marketing_opt_in_changed_at', { mode: 'date' }),
	// When the user was last asked for that consent (welcome wizard, the in-app prompt or
	// a change in Settings). The in-app prompt only shows to users never asked.
	marketingPromptedAt: timestamp('marketing_prompted_at', { mode: 'date' }),
	// Campaign (utm_* parameters) of the visit in which the account was created, so
	// signups and revenue can be attributed to campaigns without an ad-network tag.
	// Null for most users; written once at signup, never updated.
	signupAttribution: jsonb('signup_attribution').$type<SignupAttribution>(),
	createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$onUpdate(() => new Date())
});

// Check secretSettings for reference
export const readReceipt = pgEnum('read_receipt', [
	ReadReceiptOptions.NONE,
	ReadReceiptOptions.EMAIL,
	ReadReceiptOptions.NTFY
]);

export const userSettings = pgTable('user_settings', {
	id: uuid('id').defaultRandom().primaryKey(),
	ntfyEndpoint: text('ntfy_endpoint'),
	email: text('email'),
	readReceipt: readReceipt().default(ReadReceiptOptions.NONE),
	userId: uuid('user_id')
		.notNull()
		.unique()
		.references(() => user.id, { onDelete: 'cascade' })
});

export const userEncryptionKey = pgTable('user_encryption_key', {
	id: uuid('id').defaultRandom().primaryKey(),
	userId: uuid('user_id')
		.notNull()
		.unique()
		.references(() => user.id, { onDelete: 'cascade' }),
	// PBKDF2 salt for deriving the Password-Derived Key (hex-encoded, 16 bytes)
	pdkSalt: text('pdk_salt').notNull(),
	// Stored so we can upgrade iterations per-user without global migration
	pdkIterations: integer('pdk_iterations').notNull().default(600000),
	// Master Key encrypted by PDK: base64(IV || ciphertext || authTag)
	encryptedMasterKey: text('encrypted_master_key').notNull(),
	// Master Key encrypted by Recovery Key (null until recovery is set up)
	recoveryEncryptedMasterKey: text('recovery_encrypted_master_key'),
	// SHA-256 hash of recovery key (for verification during recovery)
	recoveryKeyHash: text('recovery_key_hash'),
	// True if user uses a separate encryption passphrase (OAuth users)
	usesEncryptionPassphrase: boolean('uses_encryption_passphrase').notNull().default(false),
	createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$onUpdate(() => new Date())
});

export const secretTypeEnum = pgEnum('secret_type_enum', [
	SecretType.TEXT,
	SecretType.FILE,
	SecretType.REDIRECT,
	SecretType.SNAP,
	SecretType.NEOGRAM
]);

export const organization = pgTable('organization', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
	stripeCustomerId: text('stripe_customer_id'),
	subscriptionTier: subscriptionTier('subscription_tier').default(TierOptions.CONFIDENTIAL),
	// Designates which user receives the Stripe portal link and billing emails.
	// Defaults to null (falls back to any org owner). Can be any existing org member.
	billingOwnerId: uuid('billing_owner_id').references(() => user.id, { onDelete: 'set null' }),
	// Opt-in: audit events also store the IP address and full user agent (members
	// and recipients). Off by default; turning it off erases them from past events.
	auditIpLogging: boolean('audit_ip_logging').notNull().default(false),
	// Members must have two-factor authentication (TOTP) on to use their account.
	requireMfa: boolean('require_mfa').notNull().default(false),
	// Members may connect AI agents (the scrt.link MCP server) to their account. Off:
	// API requests that identify as an agent are refused for members and org keys.
	allowAgentAccess: boolean('allow_agent_access').notNull().default(true),
	// Null for organizations created before this column existed (backfilled from the
	// audit log where it had an `organization.created` event).
	createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow()
});

export const membershipRole = pgEnum('membership_role', [
	MembershipRole.MEMBER,
	MembershipRole.ADMIN,
	MembershipRole.OWNER
]);

export const membership = pgTable(
	'membership',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		organizationId: uuid('organization_id')
			.notNull()
			.references(() => organization.id, {
				onDelete: 'cascade'
			}),
		role: membershipRole().default(MembershipRole.MEMBER)
	},
	(table) => [primaryKey({ columns: [table.userId, table.organizationId] })]
);

export const inviteStatus = pgEnum('invite_status', [
	InviteStatus.PENDING,
	InviteStatus.ACCEPTED,
	InviteStatus.REVOKED,
	InviteStatus.EXPIRED
]);

export const invite = pgTable(
	'invite',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name'),
		email: text('email').notNull(),
		organizationId: uuid('organization_id').references(() => organization.id, {
			onDelete: 'cascade'
		}),
		membershipRole: membershipRole().default(MembershipRole.MEMBER),
		token: text('token').notNull(),
		status: inviteStatus().default(InviteStatus.PENDING),
		invitedByUserId: uuid('invited_by_user_id').notNull(),
		createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
		expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
		acceptedAt: timestamp('accepted_at', { mode: 'date' })
	},
	(table) => [unique().on(table.email, table.organizationId)]
);

export const whiteLabelSite = pgTable('white_label_site', {
	id: uuid('id').defaultRandom().primaryKey(),
	customDomain: text('custom_domain').unique(),
	published: boolean('published'),
	private: boolean('private'),
	name: text('name'),
	locale: text('locale'),
	theme: jsonb('theme'),
	messages: jsonb('messages'),
	enabledSecretTypes: secretTypeEnum().array().notNull().default([SecretType.TEXT]),
	enableSecretRequests: boolean('enable_secret_requests').default(false).notNull(),
	logo: text('logo'),
	logoDarkMode: text('logo_dark_mode'),
	appIcon: text('app_icon'),
	ogImage: text('og_image'),
	createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$onUpdate(() => new Date()),
	organizationId: uuid('organization_id')
		.unique()
		.references(() => organization.id, { onDelete: 'cascade' }),
	userId: uuid('user_id')
		.unique()
		.references(() => user.id, { onDelete: 'cascade' })
});

export const session = pgTable('session', {
	id: text('id').primaryKey(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
});

// Two-factor authentication (TOTP). One row per user who started or finished setup.
export const userMfa = pgTable('user_mfa', {
	userId: uuid('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	// TOTP secret, AES-256-GCM with the server key MFA_ENCRYPTION_KEY (see #lib/server/mfa).
	encryptedSecret: text('encrypted_secret').notNull(),
	// Null while setup is unconfirmed: the secret is not enforced until a first code is accepted.
	enabledAt: timestamp('enabled_at', { withTimezone: true, mode: 'date' }),
	// TOTP time step of the last accepted code. A code is accepted only for a later step,
	// so a code can't be used twice (replay).
	lastUsedCounter: integer('last_used_counter').notNull().default(0),
	// Wrong codes since the last correct one, across all sign-ins; locks verification.
	failedAttempts: integer('failed_attempts').notNull().default(0),
	lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
	createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
});

// Single-use backup codes for when the authenticator is lost. Stored hashed.
export const userMfaBackupCode = pgTable(
	'user_mfa_backup_code',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		codeHash: text('code_hash').notNull(),
		usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' })
	},
	(table) => [index('user_mfa_backup_code_user_idx').on(table.userId)]
);

// A sign-in that passed its first factor and waits for the second. Kept apart from
// `session` (with its own cookie) so nothing that reads sessions can mistake it for one.
export const mfaChallenge = pgTable('mfa_challenge', {
	// SHA-256 of the token in the challenge cookie.
	id: text('id').primaryKey(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	// Where the sign-in continues once the second factor is accepted. Set by the server.
	next: text('next').notNull(),
	// The first factor was the password: the encryption setup after sign-in may rely on it.
	passwordVerified: boolean('password_verified').notNull().default(false),
	attempts: integer('attempts').notNull().default(0),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
});

export const emailVerificationRequest = pgTable('email_verification_request', {
	id: uuid('id').defaultRandom().primaryKey(),
	email: text('email').notNull(),
	codeHash: text('code_hash').notNull(),
	// Wrong guesses so far. Claimed atomically before each check; see checkEmailVerificationCode.
	attempts: integer('attempts').notNull().default(0),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
});

export const secret = pgTable(
	'secret',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		secretIdHash: text('secret_id_hash').notNull().unique(),
		receiptId: text('receipt_id'),
		publicKey: text('public_key').notNull(),
		meta: text('meta'),
		content: text('content'),
		publicNote: text('public_note'),
		passwordHash: text('password_hash'),
		passwordAttempts: smallint('password_attempts').notNull().default(0),
		viewLimit: smallint('view_limit').notNull().default(1),
		viewCount: smallint('view_count').notNull().default(0),
		expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
		retrievedAt: timestamp('retrieved_at', { withTimezone: true, mode: 'date' }),
		userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
		whiteLabelSiteId: uuid('white_label_site_id').references(() => whiteLabelSite.id, {
			onDelete: 'cascade'
		}),
		// The organization whose audit log records this secret's events. Fixed at
		// creation (see resolveAuditOrganizationId); null for personal use.
		organizationId: uuid('organization_id').references(() => organization.id, {
			onDelete: 'set null'
		})
	},
	// The account secrets list: a user's secrets on one site, newest expiry first.
	(table) => [
		index('secret_user_id_white_label_site_id_expires_at_idx').on(
			table.userId,
			table.whiteLabelSiteId,
			table.expiresAt
		)
	]
);

export const secretRequest = pgTable(
	'secret_request',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		// SHA-256 hash of the request ID (from URL) for lookup
		requestIdHash: text('request_id_hash').notNull().unique(),
		// RSA public key (JWK) — used by responder to encrypt
		publicKey: text('public_key').notNull(),
		// RSA private key wrapped with user's Master Key (AES-GCM). Null when an API
		// client (the MCP server) holds the private key itself: then only that client
		// can decrypt the response, and the owner's dashboard can't.
		encryptedPrivateKey: text('encrypted_private_key'),
		// Request note encrypted with noteKey (key lives in URL hash)
		encryptedNote: text('encrypted_note'),
		// Same note encrypted with user's Master Key (for owner's dashboard)
		encryptedNoteForOwner: text('encrypted_note_for_owner'),
		// User-friendly tracking identifier
		receiptId: text('receipt_id'),
		// Whether the responder is allowed to write a text message
		allowText: boolean('allow_text').notNull().default(true),
		// Whether the responder is allowed to attach a file
		allowAttachment: boolean('allow_attachment').notNull().default(false),
		// Response fields (nullable — filled when someone responds)
		wrappedResponseKey: text('wrapped_response_key'),
		encryptedResponseMeta: text('encrypted_response_meta'),
		encryptedResponseContent: text('encrypted_response_content'),
		// AES-GCM(JSON { fileKey, fileReference, fileMeta }) — same per-response AES key
		encryptedResponseFile: text('encrypted_response_file'),
		// ECDSA public key (PEM) for verifying attachment chunk download requests
		responseFilePublicKey: text('response_file_public_key'),
		// Lifecycle timestamps
		expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
		respondedAt: timestamp('responded_at', { withTimezone: true, mode: 'date' }),
		viewedAt: timestamp('viewed_at', { withTimezone: true, mode: 'date' }),
		// Relations
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		// The organization whose audit log records this request's events (see secret.organizationId).
		organizationId: uuid('organization_id').references(() => organization.id, {
			onDelete: 'set null'
		}),
		// Timestamps
		createdAt: timestamp('created_at', { mode: 'date' }).defaultNow().notNull()
	},
	(table) => [index('secret_request_user_id_idx').on(table.userId)]
);

export const rateLimit = pgTable(
	'rate_limit',
	{
		hash: text('hash').primaryKey(),
		count: integer('count').notNull().default(1),
		expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull()
	},
	(table) => [index('rate_limit_expires_at_idx').on(table.expiresAt)]
);

export const apiKey = pgTable(
	'api_key',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		// Legacy plaintext key. New keys store only keyHash; the migration that added keyHash
		// backfilled it, and this column stays (nullable) so a deployment from before the
		// hashing can still authenticate during a rollout or rollback. Drop it in a later
		// migration once that deployment is gone.
		key: text('key'),
		// SHA-256 hex of the full key (`ak_…`). Keys are 256-bit random tokens, so a fast
		// hash is enough: there is nothing to brute-force.
		keyHash: text('key_hash').unique(),
		// The prefix and last characters (`ak_…wxyz`), to recognize a key in the UI.
		keyHint: text('key_hint'),
		description: text('description'),
		// Granted ApiKeyScope values (#lib/data/api-keys). Null for keys created before
		// scopes existed: they keep every scope of their kind (effectiveApiKeyScopes).
		scopes: text('scopes').array(),
		createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
		// Null: never expires (the only option before expiration existed).
		expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
		// Updated at most hourly (see api-auth), to tell unused keys apart.
		lastUsedAt: timestamp('last_used_at', { withTimezone: true, mode: 'date' }),
		revoked: boolean('revoked').default(false),
		// The user who created the key. Set for both personal and organization keys —
		// secrets created via an organization key are attributed to the creator. Deleting
		// the account clears it on organization keys, which belong to the organization and
		// keep working; the deletion removes the account's personal keys itself.
		userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
		// Set only for organization keys. Such keys are restricted to the
		// organization's white-label domain.
		organizationId: uuid('organization_id').references(() => organization.id, {
			onDelete: 'cascade'
		})
	},
	(table) => [
		index('api_key_user_id_idx').on(table.userId),
		index('api_key_organization_id_idx').on(table.organizationId)
	]
);

export const stripeWebhookEventStatus = pgEnum('stripe_webhook_event_status', [
	'received',
	'processed',
	'failed'
]);

// Durable audit trail + idempotency guard for incoming Stripe webhooks.
// eventId is Stripe's `evt_...` id and doubles as the idempotency key.
export const stripeWebhookEvent = pgTable(
	'stripe_webhook_event',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		eventId: text('event_id').notNull().unique(),
		type: text('type').notNull(),
		customerId: text('customer_id'),
		payload: jsonb('payload').notNull(),
		status: stripeWebhookEventStatus('status').notNull().default('received'),
		error: text('error'),
		createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
		processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('stripe_webhook_event_customer_id_idx').on(table.customerId),
		index('stripe_webhook_event_type_idx').on(table.type)
	]
);

export const scope = pgEnum('scope', ['global', 'user', 'whiteLabel']);
export const stats = pgTable('stats', {
	id: serial('id').primaryKey(),
	scope: scope(),
	totalSecrets: integer('total_secrets').default(1),
	textSecrets: integer('text_secrets').default(0),
	fileSecrets: integer('file_secrets').default(0),
	redirectSecrets: integer('redirect_secrets').default(0),
	snapSecrets: integer('snap_secrets').default(0),
	neogramSecrets: integer('neogram_secrets').default(0),
	totalSecretRequests: integer('total_secret_requests').default(0),
	whiteLabelSiteId: uuid('white_label_site_id')
		.unique()
		.references(() => whiteLabelSite.id, { onDelete: 'cascade' }),
	userId: uuid('user_id')
		.unique()
		.references(() => user.id, { onDelete: 'cascade' })
});

export const auditActorType = pgEnum('audit_actor_type', [
	'user',
	'api_key',
	'anonymous',
	'system'
]);

// Append-only audit trail of an organization's activity (see #lib/server/audit).
// Holds metadata only: never secret content, notes, or anything derived from a
// secret link. No IP address or raw user agent is stored, only country and a
// coarse client ("Chrome on macOS", "API"), unless the organization opted into
// IP logging (organization.auditIpLogging).
export const auditEvent = pgTable(
	'audit_event',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		// Null for platform admin actions (`admin.*`), which belong to no organization.
		// Org logs filter by organization, so they never show these; retention only
		// deletes events of an organization, so admin events are kept.
		organizationId: uuid('organization_id').references(() => organization.id, {
			onDelete: 'cascade'
		}),
		occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' })
			.notNull()
			.defaultNow(),
		// Dotted event name, e.g. `secret.viewed` (AuditAction). Text rather than an
		// enum so new event types need no migration.
		action: text('action').notNull(),
		actorType: auditActorType('actor_type').notNull(),
		actorUserId: uuid('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		// Snapshot at the time of the event, so the record outlives the account.
		actorEmail: text('actor_email'),
		// No foreign key: revoked keys are deleted by the cleanup job, their events stay.
		apiKeyId: uuid('api_key_id'),
		targetType: text('target_type'),
		targetId: text('target_id'),
		targetLabel: text('target_label'),
		whiteLabelSiteId: uuid('white_label_site_id').references(() => whiteLabelSite.id, {
			onDelete: 'set null'
		}),
		// ISO 3166-1 alpha-2, from the hosting platform's geo header. Never the IP.
		country: text('country'),
		// Browser and OS family or API/CLI, never the raw user agent.
		client: text('client'),
		// Only when organization.auditIpLogging is on.
		ipAddress: text('ip_address'),
		userAgent: text('user_agent'),
		metadata: jsonb('metadata').$type<Record<string, unknown>>()
	},
	(table) => [
		index('audit_event_org_occurred_at_idx').on(table.organizationId, table.occurredAt),
		index('audit_event_target_idx').on(table.targetType, table.targetId, table.action)
	]
);

// Platform usage over time, for the admin Stats page: how often something happened
// per hour, never who did it. `stats` only keeps running totals and secrets are
// deleted after use, so this is the only history there is. See #lib/server/usage.
export const usageCounter = pgTable(
	'usage_counter',
	{
		// Start of the hour (UTC) the events fell in.
		hour: timestamp('hour', { withTimezone: true, mode: 'date' }).notNull(),
		// UsageMetric (#lib/data/usage), e.g. `secret.created`. Text so new metrics
		// need no migration.
		metric: text('metric').notNull(),
		// One breakdown of the metric (secret type, sign-in method, …); '' for none.
		dimension: text('dimension').notNull().default(''),
		count: integer('count').notNull().default(0)
	},
	(table) => [primaryKey({ columns: [table.hour, table.metric, table.dimension] })]
);

export const cronRunStatus = pgEnum('cron_run_status', ['running', 'succeeded', 'failed']);

// One row per run of the nightly cron job, for admin Monitoring: a job that stopped
// running or keeps failing is otherwise only visible in the platform logs.
export const cronRun = pgTable(
	'cron_run',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		job: text('job').notNull(),
		status: cronRunStatus('status').notNull().default('running'),
		startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
		finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
		// What each step did (rows deleted, contacts synced) and which steps failed.
		summary: jsonb('summary').$type<Record<string, unknown>>()
	},
	(table) => [index('cron_run_job_started_at_idx').on(table.job, table.startedAt)]
);

// Days with at least one sign-in per user, without times: "active users" for a
// period are the distinct users here. Kept 400 days (cron), enough for every range.
export const userActiveDay = pgTable(
	'user_active_day',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		day: date('day', { mode: 'string' }).notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.day] }),
		index('user_active_day_day_idx').on(table.day)
	]
);

// --- OAuth for the hosted MCP server (#lib/server/oauth.ts) ---

// Clients registered through Dynamic Client Registration (RFC 7591), e.g. Claude or
// ChatGPT when someone adds scrt.link as a connector. Public clients: no secret, PKCE.
export const oauthClient = pgTable('oauth_client', {
	id: text('id').primaryKey(),
	// Self-declared by the client, so shown on the consent page next to the redirect host.
	clientName: text('client_name'),
	redirectUris: text('redirect_uris').array().notNull(),
	createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow()
});

// Authorization codes: single use, minutes long. Only the SHA-256 of the code is stored.
export const oauthAuthorizationCode = pgTable('oauth_authorization_code', {
	codeHash: text('code_hash').primaryKey(),
	clientId: text('client_id')
		.notNull()
		.references(() => oauthClient.id, { onDelete: 'cascade' }),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	redirectUri: text('redirect_uri').notNull(),
	codeChallenge: text('code_challenge').notNull(),
	// RFC 8707 resource the token will be bound to (the MCP endpoint URL).
	resource: text('resource').notNull(),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
	// Set when the code is exchanged, with the grant it was exchanged for: a replayed code
	// (RFC 6749 section 4.1.2) revokes that grant's tokens. The row stays until it expires.
	usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' }),
	grantId: uuid('grant_id')
});

// Access and refresh tokens. Only the SHA-256 of each token is stored; tokens are 256-bit
// random strings, so a fast hash is enough. A grant (one consent) shares a grantId, so
// revoking a connected app removes all its tokens at once.
export const oauthToken = pgTable(
	'oauth_token',
	{
		tokenHash: text('token_hash').primaryKey(),
		kind: text('kind').$type<'access' | 'refresh'>().notNull(),
		grantId: uuid('grant_id').notNull(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		resource: text('resource').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
		expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
		// Set when a refresh token is rotated. The used row stays until it expires, so a
		// second use is recognized as theft and revokes the grant (OAuth 2.1 section 4.3.1).
		usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('oauth_token_user_idx').on(table.userId),
		index('oauth_token_grant_idx').on(table.grantId)
	]
);

export type User = typeof user.$inferSelect;
export type UserEncryptionKey = typeof userEncryptionKey.$inferSelect;
export type Organization = typeof organization.$inferSelect;
export type Membership = typeof membership.$inferSelect;
export type Invite = typeof invite.$inferSelect;
export type UserSettings = typeof userSettings.$inferSelect;
export type Session = typeof session.$inferSelect;
export type EmailVerificationRequest = typeof emailVerificationRequest.$inferSelect;
export type Secret = typeof secret.$inferSelect;
export type APIKey = typeof apiKey.$inferSelect;
export type SecretRequest = typeof secretRequest.$inferSelect;
export type Stats = typeof stats.$inferSelect;
export type StripeWebhookEvent = typeof stripeWebhookEvent.$inferSelect;
export type AuditEvent = typeof auditEvent.$inferSelect;
export type UserMfa = typeof userMfa.$inferSelect;
export type MfaChallenge = typeof mfaChallenge.$inferSelect;
export type CronRun = typeof cronRun.$inferSelect;
export type OAuthClient = typeof oauthClient.$inferSelect;
export type OAuthToken = typeof oauthToken.$inferSelect;
