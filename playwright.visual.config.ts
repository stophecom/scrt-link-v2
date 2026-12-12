// Playwright configuration for the visual regression tests (e2e/visual.test.ts).
// Runs in Node, inside the official Playwright Docker image only: locally through
// `pnpm test:visual` (bin/visual-docker.sh), in CI as the `visual` job of ci.yml.
// It serves a production build (adapter-node, inert .env.test values) on
// localhost, so nothing outside the container affects the screenshots.

import { defineConfig, devices } from '@playwright/test';

// Fonts render differently on macOS, Windows and Linux (and across Linux
// distributions), so a screenshot is only comparable with baselines taken in the
// same image. Refuse to run anywhere else rather than report false diffs.
if (!process.env.PLAYWRIGHT_VISUAL_CONTAINER) {
	throw new Error(
		'Visual tests run in the Playwright Docker image only: use `pnpm test:visual` ' +
			'(or `pnpm test:visual:update` to rewrite the baselines).'
	);
}

const PORT = 4173;
// `localhost`, not 127.0.0.1: any other host is looked up as a white-label domain.
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
	testDir: 'e2e',
	testMatch: /visual\.test\.ts/,
	// No platform suffix: there is only one platform (see above).
	snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{projectName}/{arg}{ext}',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	// A screenshot that only matches on a retry is a flaky screenshot: fail it.
	retries: 0,
	reporter: process.env.CI
		? [['github'], ['html', { open: 'never' }]]
		: [['list'], ['html', { open: 'never' }]],
	expect: {
		toHaveScreenshot: {
			// Freeze CSS animations and transitions (finite ones jump to their end
			// state), and hide the text caret.
			animations: 'disabled',
			caret: 'hide',
			scale: 'css',
			// Same image, same build: pixels should match exactly. An absolute count,
			// not a ratio: on a tall full-page shot, 0.2% once hid a recoloured button.
			// This leaves room for a few anti-aliased edges, not a restyled element.
			maxDiffPixels: 50
		}
	},
	use: {
		baseURL: ORIGIN,
		// The demos (secret, white-label, encryption), the 0s-and-1s background and
		// the scrambled link all render a fixed poster frame under reduced motion.
		// A context option only: as a top-level `use` key it is silently ignored.
		contextOptions: { reducedMotion: 'reduce' },
		locale: 'en-US',
		timezoneId: 'UTC',
		trace: 'retain-on-failure'
	},
	projects: [
		{
			name: 'desktop-light',
			use: { ...devices['Desktop Chrome'], colorScheme: 'light' }
		},
		{
			name: 'desktop-dark',
			use: { ...devices['Desktop Chrome'], colorScheme: 'dark' }
		},
		{
			name: 'mobile-light',
			use: { ...devices['Pixel 7'], colorScheme: 'light' }
		},
		{
			name: 'mobile-dark',
			use: { ...devices['Pixel 7'], colorScheme: 'dark' }
		}
	],
	webServer: {
		// Built beforehand with ADAPTER=node (bin/visual-run.sh). Runtime env
		// (`$env/dynamic/*`) gets the same inert values; anonymous public pages
		// never open the database connection.
		command: 'node --env-file=.env.test build',
		// Not a page: pages send a ~17 KB `link` (modulepreload) header, over the
		// 16 KB Node allows, so the readiness probe would never see them load.
		url: `${ORIGIN}/robots.txt`,
		env: { PORT: String(PORT), ORIGIN },
		reuseExistingServer: false,
		timeout: 60_000
	}
});
