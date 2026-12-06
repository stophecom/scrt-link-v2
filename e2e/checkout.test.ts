import { expect, test } from '@playwright/test';

import { authFile } from './auth';

// Starts a real Stripe Checkout from the pricing page and stops on Stripe's
// hosted page: it proves our checkout endpoint, the live price catalog and
// Stripe agree, without paying. (Paying would leave the shared e2e account
// subscribed, and every later run would then hit "already subscribed".)
//
// Safety rails, all enforced below:
// - opt-in: runs only with E2E_STRIPE_CHECKOUT=1;
// - never against production hosts;
// - only a test-mode session (cs_test_…) is let through to the browser;
// - a plan *change* (PUT, for an account that already subscribes) is blocked.
//
// Run locally (dev uses Stripe test keys):
//   E2E_STRIPE_CHECKOUT=1 PUBLIC_ENV=development pnpm test:e2e e2e/checkout.test.ts

const PRODUCTION_HOSTS = ['scrt.link', 'www.scrt.link'];

test.use({ storageState: authFile });

test.beforeEach(({ baseURL }) => {
	test.skip(!process.env.E2E_STRIPE_CHECKOUT, 'Set E2E_STRIPE_CHECKOUT=1 to run checkout tests.');
	test.skip(
		!baseURL || PRODUCTION_HOSTS.includes(new URL(baseURL).hostname),
		'Checkout tests never run against production.'
	);
});

test('a personal plan opens Stripe Checkout in test mode', async ({ page }) => {
	let session: { id?: string; livemode?: boolean } | undefined;

	await page.route('**/api/v1/plans/checkout', async (route) => {
		if (route.request().method() !== 'POST') {
			// PUT changes an existing subscription: never do that from a test.
			await route.abort();
			return;
		}
		const response = await route.fetch();
		session = await response.json();
		if (!session?.id?.startsWith('cs_test_') || session.livemode !== false) {
			// Keep the browser away from a live-mode Checkout page.
			await route.fulfill({ status: 500, json: { message: 'Refusing a live-mode session.' } });
			return;
		}
		await route.fulfill({ response });
	});

	await page.goto('/pricing');
	await page.waitForLoadState('networkidle');

	// The e2e account is shared: if it already subscribes (on any plan), the
	// page offers plan changes or shows the plan as active, not a checkout.
	test.skip(
		(await page.getByTestId('personal-subscription-info').count()) > 0,
		'The e2e account already has a subscription; checkout is for new subscribers.'
	);

	const selectPlan = page.getByTestId('select-plan-Secret');
	await expect(selectPlan).toBeVisible();
	const checkoutRequest = page.waitForRequest('**/api/v1/plans/checkout');
	await selectPlan.click();

	const request = await checkoutRequest;
	// Belt and braces: the route handler above already aborts a PUT.
	test.skip(
		request.method() !== 'POST',
		'The e2e account already has a subscription; checkout is for new subscribers.'
	);

	await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30000 });

	expect(session?.id, 'checkout must be a Stripe test-mode session').toMatch(/^cs_test_/);
	expect(session?.livemode).toBe(false);
	await expect(page.getByText('Secret').first()).toBeVisible();
	await expect(page.getByText(/^(sandbox|test mode)$/i).first()).toBeVisible();
});
