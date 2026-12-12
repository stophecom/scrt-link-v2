import { fileURLToPath } from 'node:url';

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import svg from '@poppanator/sveltekit-svg';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import fs from 'fs';
import { searchForWorkspaceRoot } from 'vite';
import { defineConfig } from 'vitest/config';

const httpsConfig = fs.existsSync('./wl.scrt.link-key.pem')
	? { key: fs.readFileSync('./wl.scrt.link-key.pem'), cert: fs.readFileSync('./wl.scrt.link.pem') }
	: undefined;

export default defineConfig({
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
		sveltekit(),
		svg(),
		tailwindcss()
	],
	test: {
		// Every project extends this config, so the SvelteKit plugin resolves
		// `$app/*`, `$env/*`, `$lib` and `.svelte.ts` runes in tests too.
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
				// teardown errors in browser mode) and only need `$lib`.
				resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) } },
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
