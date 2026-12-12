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

/**
 * Replaces IntersectionObserver with one that reports every observed element as
 * on screen, at once. A full-page screenshot doesn't scroll, so sections that
 * reveal themselves on scroll would stay hidden; and scrolling through first
 * isn't reliable either: a component that hydrates after the scroll pass
 * observes its section off screen and hides it for good.
 */
const showEverything = () => {
	window.IntersectionObserver = class {
		readonly root = null;
		readonly rootMargin = '0px';
		readonly thresholds = [0];
		constructor(private callback: IntersectionObserverCallback) {}
		observe(target: Element) {
			const rect = target.getBoundingClientRect();
			const entry = {
				target,
				isIntersecting: true,
				intersectionRatio: 1,
				boundingClientRect: rect,
				intersectionRect: rect,
				rootBounds: null,
				time: performance.now()
			} as IntersectionObserverEntry;
			queueMicrotask(() => this.callback([entry], this as unknown as IntersectionObserver));
		}
		unobserve() {}
		disconnect() {}
		takeRecords() {
			return [];
		}
	};
};

/** Waits until nothing on the page is still loading or about to change. */
const settle = async (page: Page) => {
	await page.waitForLoadState('networkidle');
	// Lazy images below the fold would load or not depending on timing.
	await page.evaluate(async () => {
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
		await page.addInitScript(showEverything);
		await page.goto(path);
		await settle(page);

		await expect(page).toHaveScreenshot(`${name}.png`, {
			fullPage: true,
			// The copyright year comes from the clock.
			mask: [page.getByText(/^©\d{4} /)]
		});
	});
}
