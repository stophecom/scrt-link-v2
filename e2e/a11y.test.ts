// Accessibility checks (axe-core, WCAG 2.1 A/AA) on key public pages, in light and dark mode.
// Runs in the `e2e` project, so locally and against every Vercel deployment.
// Fails with each violation's rule, impact and offending elements.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const pages = [
	'/',
	'/text',
	'/file',
	'/request',
	'/pricing',
	'/business',
	'/security',
	'/faq',
	'/login',
	'/signup'
];

/**
 * Run axe on the page. Contrast is not checked inside aria-hidden subtrees: those are
 * decorative (cipher backgrounds, animated demos), which WCAG 1.4.3 exempts as
 * "pure decoration". Every other rule still covers them.
 */
async function analyze(page: Page) {
	// Sequential: axe refuses to start while another run is in progress on the page.
	const all = await new AxeBuilder({ page })
		.withTags(WCAG_TAGS)
		.disableRules(['color-contrast'])
		.analyze();
	const contrast = await new AxeBuilder({ page })
		.withRules(['color-contrast'])
		.exclude('[aria-hidden="true"]')
		.analyze();
	return [...all.violations, ...contrast.violations];
}

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`accessibility (${colorScheme})`, () => {
		test.use({ colorScheme });

		for (const path of pages) {
			test(path, async ({ page }) => {
				await page.goto(path);
				// Wait for hydration: some controls only get their accessible names client-side.
				await page.waitForLoadState('networkidle');

				const violations = (await analyze(page)).map((v) => ({
					rule: v.id,
					impact: v.impact,
					help: v.help,
					targets: v.nodes.map((n) => n.target.join(' '))
				}));
				expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
			});
		}
	});
}
