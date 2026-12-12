// Visual regression: screenshots of the core app screens (what a visitor sees
// on load, not the full page), compared with the baselines in
// e2e/__screenshots__/. Runs in the Playwright Docker image against a local
// production build; see playwright.visual.config.ts for the projects (desktop
// and mobile, light and dark) and CLAUDE.md for updating the baselines.
//
// Deliberately narrow: marketing pages (/business, /security, /faq) change copy
// and layout often, and full-page baselines of them broke on every such PR.
// /pricing is left out because its plans come from Stripe, which the inert keys
// of the local build can't reach. Lighthouse still audits all of them.

import { expect, type Page, test } from '@playwright/test';

const pages = [
	{ path: '/', name: 'home' },
	{ path: '/text', name: 'text' },
	{ path: '/file', name: 'file' },
	{ path: '/request', name: 'request' },
	{ path: '/login', name: 'login' },
	{ path: '/signup', name: 'signup' }
];

/**
 * Replaces IntersectionObserver with one that reports every observed element as
 * on screen, at once, so elements that reveal themselves on scroll are always in
 * their final state, however late the page hydrates.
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

/** Waits until nothing on the page is still loading. */
const settle = async (page: Page) => {
	await page.waitForLoadState('networkidle');
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
};

for (const { path, name } of pages) {
	test(`${name} (${path})`, async ({ page }) => {
		await page.addInitScript(showEverything);
		await page.goto(path);
		await settle(page);

		await expect(page).toHaveScreenshot(`${name}.png`);
	});
}
