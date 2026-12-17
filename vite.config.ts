import { paraglideVitePlugin } from '@inlang/paraglide-js';
import svg from '@poppanator/sveltekit-svg';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import fs from 'fs';
import { mdsvex } from 'mdsvex';
import type { PreprocessorGroup } from 'svelte/compiler';
import { searchForWorkspaceRoot } from 'vite';
import { defineConfig } from 'vitest/config';

import { mcpAppViews } from './src/lib/mcp-app/vite-plugin.ts';
import { remarkDocs } from './src/lib/server/docs/remark-docs.ts';

const httpsConfig = fs.existsSync('./wl.scrt.link-key.pem')
	? { key: fs.readFileSync('./wl.scrt.link-key.pem'), cert: fs.readFileSync('./wl.scrt.link.pem') }
	: undefined;

export default defineConfig({
	define: {
		// CSRF_CHECK_ORIGIN=false trusts every origin for form posts. Debugging only
		// (docker-compose sets it so the container can be reached by IP).
		__CSRF_CHECK_ORIGIN__: JSON.stringify(process.env.CSRF_CHECK_ORIGIN !== 'false')
	},
	server: {
		host: true,
		allowedHosts: ['wl.scrt.link'], // To test multi-tenant setup. Add to /etc/hosts locally
		https: httpsConfig,
		fs: {
			allow: [
				// Search for the workspace root (where pnpm-workspace.yaml is)
				searchForWorkspaceRoot(process.cwd())
			]
		}
	},
	plugins: [
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'preferredLanguage', 'url', 'baseLocale']
			// disableAsyncLocalStorage: true // Only Vercel
		}),
		// SvelteKit options live here, not in svelte.config.js (supported since Kit 2.62,
		// required by Kit 3). Options Kit doesn't own pass through to vite-plugin-svelte.
		sveltekit({
			extensions: ['.svelte', '.svx', '.md'],
			// mdsvex 0.12 types `markup` as requiring `filename`, which Svelte 5 makes optional.
			// The runtime contract is the same; only the declared type lags.
			// `.svx` are the docs guides (src/lib/docs/guides): plain Markdown, with code
			// blocks, callouts and heading anchors added by remarkDocs at build time. The
			// highlighter is a no-op only so mdsvex leaves code fences to remarkDocs.
			preprocess: [
				vitePreprocess(),
				mdsvex({ extensions: ['.md'] }) as PreprocessorGroup,
				mdsvex({
					extensions: ['.svx'],
					smartypants: false,
					remarkPlugins: [remarkDocs],
					highlight: { highlighter: (code: string) => code }
				}) as PreprocessorGroup
			],

			adapter:
				process.env.ADAPTER === 'node'
					? (await import('@sveltejs/adapter-node')).default()
					: (await import('@sveltejs/adapter-vercel')).default({
							// Previews use the staging database, which sits near Frankfurt. Served from
							// iad1, every query crosses the Atlantic and requests hit the 15 s function
							// timeout (504s in the e2e runs); fra1 answers in ~20 ms. Production keeps
							// the project's regions.
							regions: process.env.VERCEL_ENV === 'preview' ? ['fra1'] : undefined,
							// The nightly cron (/api/v1/cron) needs up to 300 s. Set it here, not with a
							// route-level `export const config`: any per-route config splits the app into
							// several Vercel functions, routed by the raw path. Localized paths (/de/...)
							// are only resolved by the `reroute` hook, so they would land in the catch-all
							// function, which doesn't serve them, and 404.
							maxDuration: 300
						}),

			// Kit's cross-site form check is off: hooks.server.ts runs the same check
			// (#lib/server/csrf.ts), which can exempt the OAuth token endpoints. Kit 3 can't.
			csrf: { trustedOrigins: ['*'] },

			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['none'],
					'script-src': [
						'self',
						// Hashes of mode-watcher's inline anti-FOUC `setInitialMode` script in <head>.
						// SvelteKit doesn't nonce library-injected head scripts, so it must be allowlisted
						// by hash. The script is built from `setInitialMode.toString()`, so its text (and
						// hash) depends on how the bundler prints that function: the first hash is the
						// production build, the second the dev server. Re-check both after upgrading
						// mode-watcher, Vite or Svelte, or changing <ModeWatcher> props.
						'sha256-Cr3r+iKjDTUxJaxM3r/Iq0ow6clOB9AqoT6j0wMFMIM=',
						'sha256-94WxU203ItVdYeuHa4UBPQzWANAxvaHV/BgTnRrE/14=',
						'https://vercel.live',
						'https://www.google.com',
						'https://www.gstatic.com'
					],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': [
						'self',
						'data:',
						'blob:',
						'https://*.os.zrh1.flow.swiss',
						'https://scrt-link.imgix.net',
						'https://lh3.googleusercontent.com'
					],
					'media-src': ['self'],
					'connect-src': ['self', 'data:', 'https://*.os.zrh1.flow.swiss', 'https://plausible.io'],
					'frame-src': ['self', 'https://vercel.live', 'https://www.google.com'],
					'worker-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'frame-ancestors': ['none'],
					'form-action': ['self'],
					'manifest-src': ['self']
				}
			}
		}),
		svg(),
		tailwindcss(),
		mcpAppViews()
	],
	test: {
		// The unit and integration projects extend this config, so the SvelteKit
		// plugin resolves `$app/*`, `$env/*`, `#lib` and `.svelte.ts` runes in
		// tests too. The browser project opts out (see below).
		// Vitest 5 clears mock call history before every test (`clearMocks`).
		// Vitest runs in mode `test`, which loads `.env.test` over `.env`.
		projects: [
			{
				extends: true,
				test: {
					name: 'unit',
					environment: 'node',
					include: ['src/**/*.spec.ts', 'packages/*/src/**/*.spec.ts'],
					exclude: [
						'src/**/*.browser.spec.ts',
						'packages/*/src/**/*.browser.spec.ts',
						'src/**/*.int.spec.ts'
					]
				}
			},
			{
				// Browser specs exercise framework-free crypto, so they skip the
				// SvelteKit plugin (its SSR dev server slows startup and logs
				// teardown errors in browser mode). `#lib` still resolves through
				// the `imports` field in package.json. Vitest 5 makes inline projects
				// extend the root config by default, so opt out explicitly.
				extends: false,
				test: {
					name: 'browser',
					include: ['src/**/*.browser.spec.ts', 'packages/*/src/**/*.browser.spec.ts'],
					browser: {
						enabled: true,
						// CI forces headless mode, which the `preview` provider rejects.
						provider: playwright(),
						instances: [{ browser: 'chromium' }]
					}
				}
			},
			{
				// Runs against a dedicated Postgres (see `pnpm db:test:start`), never
				// the dev database: every test truncates all tables.
				extends: true,
				test: {
					name: 'integration',
					environment: 'node',
					include: ['src/**/*.int.spec.ts'],
					globalSetup: ['src/test/integration/global-setup.ts'],
					setupFiles: ['src/test/integration/setup.ts'],
					// One worker, files in sequence: tests share (and truncate) one database.
					// Isolation stays on: files `vi.mock` service boundaries before a dynamic
					// import, and those mocks must not leak into the next file.
					pool: 'forks',
					maxWorkers: 1,
					testTimeout: 20000,
					hookTimeout: 60000
				}
			}
		]
	}
});
