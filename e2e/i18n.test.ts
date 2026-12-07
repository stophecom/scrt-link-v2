import { expect, test } from '@playwright/test';

/**
 * Localized URLs (/de, /de/about, ...) only resolve through the `reroute` hook in
 * src/hooks.ts, which strips the locale prefix. On Vercel that works only while
 * the app is one function: a route-level `export const config` makes
 * adapter-vercel split the app into several functions routed by the *raw* path,
 * and /de/... then lands in a catch-all function that 404s (Release 2026120701).
 * Run against each deployment, so the split is caught before it reaches users.
 *
 * The browser asks for German: the locale strategy checks the preferred language
 * before the URL, so an English Accept-Language would redirect /de away.
 */
test.use({ locale: 'de-DE' });

for (const path of ['/de', '/de/about']) {
	test(`localized page ${path} is served in German`, async ({ page }) => {
		const response = await page.goto(path);

		expect(response?.status()).toBe(200);
		await expect(page.locator('html')).toHaveAttribute('lang', 'de');
		await expect(page.locator('h1')).toBeVisible();
	});
}
