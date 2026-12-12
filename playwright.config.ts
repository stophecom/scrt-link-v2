import type { PlaywrightTestConfig } from '@playwright/test';
// Run local tests headed: PUBLIC_ENV=development pnpm test:e2e --ui --headed
const isLocalTest = process.env.PUBLIC_ENV === 'development';

// Local runs read E2E_USER_EMAIL/PASSWORD from .env (CI/Vercel set them directly).
// Variables already set in the environment are not overwritten.
if (isLocalTest) process.loadEnvFile('.env');

// White-label behaviour depends on the request host, so it can only be tested
// against a real tenant domain. Vercel preview deployments are served from
// *.vercel.app and never carry a tenant host (tenant-prefixed preview URLs are
// an Enterprise-only feature), so this project points at a custom domain we own
// and is skipped whenever E2E_WHITE_LABEL_URL is unset.
const whiteLabelURL = process.env.E2E_WHITE_LABEL_URL;
const whiteLabelTests = /white-label\.test\.ts/;
// Signs in with its own account (E2E_MFA_USER_*), so it doesn't need the shared login.
const twoFactorTests = /two-factor\.test\.ts/;
// Screenshot comparisons have their own config (playwright.visual.config.ts).
const visualTests = /visual\.test\.ts/;

const sharedProjects = (): PlaywrightTestConfig['projects'] => [
	{ name: 'setup', testMatch: /global\.setup\.ts/ },
	{
		name: 'e2e',
		dependencies: ['setup'],
		testIgnore: [/global\.setup\.ts/, whiteLabelTests, twoFactorTests, visualTests]
	},
	{ name: 'two-factor', testMatch: twoFactorTests },
	// The white-label project authenticates nobody: every test in it asserts that
	// an outsider is turned away, so it must not depend on the `setup` login.
	...(whiteLabelURL
		? [
				{
					name: 'white-label',
					testMatch: whiteLabelTests,
					use: { baseURL: whiteLabelURL }
				}
			]
		: [])
];

// Runs in local webserver
const config: PlaywrightTestConfig = {
	// webServer: {
	// 	command: 'VERCEL_URL=http://localhost:5173 pnpm run build && pnpm run preview',
	// 	port: 4173
	// },
	use: {
		baseURL: 'https://localhost:5173',
		contextOptions: {
			permissions: ['clipboard-read', 'clipboard-write']
		},
		video: 'off',
		screenshot: 'only-on-failure'
	},
	testDir: 'e2e',
	projects: sharedProjects()
};

// Runs on published websites
const configPublished: PlaywrightTestConfig = {
	timeout: 60000,
	// Deployed functions occasionally time out (Vercel 504); retry once rather than
	// failing the release, and keep a trace so a real regression is still debuggable.
	retries: 1,
	use: {
		trace: 'on-first-retry',
		extraHTTPHeaders: {
			'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET || ''
		},
		contextOptions: {
			permissions: ['clipboard-read', 'clipboard-write']
		},
		video: 'on',
		screenshot: 'only-on-failure',
		baseURL: process.env.VERCEL_URL
	},
	testDir: 'e2e',
	projects: sharedProjects()
};

export default isLocalTest ? config : configPublished;
