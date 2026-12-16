import { defineEnvVars } from '@sveltejs/kit/env';

// Environment variables the app reads (SvelteKit 3, `defineEnvVars`). Import them from
// `$app/env/private` (server only) or `$app/env/public`. Every variable read in code must
// be listed here and documented in .env.example.
//
// `static: true` inlines the build-time value and fails the build when it is unset.
// The `schema` passthroughs are read at startup and may be unset; their users handle that:
// the database and MFA modules throw a descriptive error, the Brevo webhook rejects every
// request, the newsletter list ID and the cron heartbeat URL are optional.
export const variables = defineEnvVars({
	PUBLIC_IMGIX_CDN_URL: { public: true, static: true },
	STRIPE_WEBHOOK_SECRET: { static: true },
	BREVO_WEBHOOK_SECRET: { schema: (input) => input },
	PUBLIC_S3_BUCKET: { public: true, static: true },
	PUBLIC_S3_CDN_BUCKET: { public: true, static: true },
	CRON_SECRET: { static: true },
	CRON_HEARTBEAT_URL: { schema: (input) => input },
	PUBLIC_PRODUCTION_URL: { public: true, static: true },
	PUBLIC_ENV: { public: true, static: true },
	RECAPTCHA_SERVER_KEY: { static: true },
	VERCEL_URL: { static: true },
	VERCEL_API_TOKEN: { static: true },
	VERCEL_PROJECT_ID: { static: true },
	VERCEL_TEAM_ID: { static: true },
	S3_ACCESS_KEY: { static: true },
	S3_SECRET_KEY: { static: true },
	PUBLIC_S3_ENDPOINT: { public: true, static: true },
	GOOGLE_CLIENT_ID: { static: true },
	GOOGLE_CLIENT_SECRET: { static: true },
	MFA_ENCRYPTION_KEY: { schema: (input) => input },
	RATE_LIMIT_COOKIE_SECRET: { static: true },
	STRIPE_SECRET_KEY: { static: true },
	BREVO_NEWSLETTER_LIST_ID: { schema: (input) => input },
	BREVO_API: { static: true },
	BREVO_MQL_LIST_ID: { static: true },
	POSTGRES_URL: { schema: (input) => input },
	AGENT_ACCESS_DISABLED: { schema: (input) => input },
	PUBLIC_RECAPTCHA_CLIENT_KEY: { public: true, static: true }
});
