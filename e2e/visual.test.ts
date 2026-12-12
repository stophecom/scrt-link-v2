// Visual regression: full-page screenshots of the public pages, compared with the
// baselines in e2e/__screenshots__/. Runs in the Playwright Docker image against
// a local production build; see playwright.visual.config.ts for the projects
// (desktop and mobile, light and dark) and how to update the baselines.

import { expect, type Page, test } from '@playwright/test';

// /pricing is not here: its plans come from Stripe, which the inert keys of the
// local build can't reach. Lighthouse still audits it on every preview.
const pages = [
	{ path: '/', name: 'home' },
	{ path: '/text', name: 'text' },
	{ path: '/file', name: 'file' },
	{ path: '/request', name: 'request' },
	{ path: '/business', name: 'business' },
	{ path: '/security', name: 'security' },
	{ path: '/faq', name: 'faq' },
	{ path: '/login', name: 'login' },
	{ path: '/signup', name: 'signup' }
];

/** Waits until nothing on the page is still loading or about to change. */
const settle = async (page: Page) => {
	await page.waitForLoadState('networkidle');
	// A full-page screenshot is taken without scrolling, so sections that reveal
	// themselves on scroll (IntersectionObserver) would stay hidden, and lazy
	// images below the fold would load or not depending on timing.
	await page.evaluate(async () => {
		const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
		// 'instant': the page may set `scroll-behavior: smooth`, and a header that
		// reacts to scrolling must be back in place before the screenshot.
		for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight / 2) {
			window.scrollTo({ top: y, behavior: 'instant' });
			await frame();
			await frame();
		}
		window.scrollTo({ top: 0, behavior: 'instant' });
		while (window.scrollY !== 0) await frame();
		await frame();

		const images = [...document.images];
		for (const img of images) img.loading = 'eager';
		await Promise.all(
			images.map((img) =>
				img.complete
					? null
					: new Promise((resolve) => {
							img.addEventListener('load', resolve);
							img.addEventListener('error', resolve);
						})
			)
		);
		await document.fonts.ready;
	});
};

for (const { path, name } of pages) {
	test(`${name} (${path})`, async ({ page }) => {
		await page.goto(path);
		await settle(page);

		await expect(page).toHaveScreenshot(`${name}.png`, {
			fullPage: true,
			// The copyright year comes from the clock.
			mask: [page.getByText(/^©\d{4} /)]
		});
	});
}
