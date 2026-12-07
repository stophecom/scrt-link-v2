import { expect, test } from '@playwright/test';

/**
 * White-label instances are invitation-only: people join through
 * /invite/[token], and the signup page renders a notice with no form.
 *
 * The restriction used to live only in the UI — the `signupWithEmail` action was
 * wired unconditionally, so a direct POST registered an account on the branded
 * origin and walked through OTP verification to an authenticated session. These
 * tests exercise that path from the outside, on a real custom domain, because
 * the tenant host is what the server gate keys on.
 *
 * Every test here is a negative one: each asserts an outsider is turned away, so
 * a passing run creates no account, sends no mail and leaves no state behind. A
 * regression fails loudly instead of quietly provisioning an account.
 *
 * Runs only when E2E_WHITE_LABEL_URL is set (see playwright.config.ts).
 */

// A mailbox on our own domain. Nothing should ever be delivered here; if a
// regression lets the signup through, the bounce is the alarm.
const PROBE_EMAIL = 'e2e-white-label-probe@scrt.link';
const SESSION_COOKIE = 'auth-session-v2';

const setCookieHeaders = (response: { headersArray(): { name: string; value: string }[] }) =>
	response
		.headersArray()
		.filter(({ name }) => name.toLowerCase() === 'set-cookie')
		.map(({ value }) => value);

/**
 * Basic rendering. These also guard the suite below against a false pass: if the
 * custom domain stopped resolving, or served the default app instead of the
 * tenant, every "outsider is turned away" assertion would succeed for the wrong
 * reason.
 */
test.describe('white-label instance renders', () => {
	test('serves the branded home page with the secret form', async ({ page }) => {
		const response = await page.goto('/');

		expect(response?.status()).toBe(200);
		await expect(page.getByTestId('input-secret-content')).toBeVisible();
		await expect(page.getByTestId('secret-form-submit')).toBeVisible();
	});

	test('wears the tenant branding, not ours', async ({ page }) => {
		await page.goto('/');

		// The tenant's own name is set per site, so assert the inverse: the default
		// app branding must not leak onto a white-label host.
		expect(await page.title()).not.toContain('scrt.link');
		await expect(page.locator('header')).toBeVisible();
	});

	test('offers anonymous visitors a way to sign in', async ({ page }) => {
		await page.goto('/');

		// Href rather than label: the button text is localized per tenant locale.
		await expect(page.locator('header a[href*="/login"]')).toBeVisible();
	});

	test('login page renders its form', async ({ page }) => {
		const response = await page.goto('/login');

		expect(response?.status()).toBe(200);
		await expect(page.locator('h1')).toContainText('Sign in');
		await expect(page.getByTestId('input-email')).toBeVisible();
		await expect(page.getByTestId('submit-email')).toBeVisible();
	});

	test.describe('in another language', () => {
		// See e2e/i18n.test.ts: /de/... must survive the Vercel function routing.
		test.use({ locale: 'de-DE' });

		for (const path of ['/de', '/de/login']) {
			test(`serves ${path} in German`, async ({ page }) => {
				const response = await page.goto(path);

				expect(response?.status()).toBe(200);
				await expect(page.locator('html')).toHaveAttribute('lang', 'de');
			});
		}
	});

	test('an unknown route is a 404, not a fallback into the main app', async ({ page }) => {
		const response = await page.goto('/this-route-does-not-exist-e2e');

		expect(response?.status()).toBe(404);
	});

	test('sends the relaxed frame headers white-label pages need', async ({ request }) => {
		// White-label pages may be embedded same-origin; everything else is
		// frame-denied. Unit-tested in security-headers.spec.ts — this confirms the
		// headers actually survive to a real tenant response.
		const response = await request.get('/');
		const headers = response.headers();

		expect(headers['x-frame-options']).toBe('SAMEORIGIN');
		expect(headers['content-security-policy']).toContain("frame-ancestors 'self'");
		expect(headers['x-content-type-options']).toBe('nosniff');
	});
});

test.describe('white-label instance is invitation-only', () => {
	test('signup page offers no way to register', async ({ page }) => {
		await page.goto('/signup');

		await expect(page.getByText(/private instance/i)).toBeVisible();
		await expect(page.getByTestId('input-email')).toHaveCount(0);
		await expect(page.getByTestId('submit-email')).toHaveCount(0);
	});

	test('a direct POST to signupWithEmail is rejected', async ({ request, baseURL }) => {
		// The exploit: the form is hidden, but the action was still live.
		const response = await request.post('/signup?/signupWithEmail', {
			headers: { origin: baseURL! },
			form: { email: PROBE_EMAIL },
			maxRedirects: 0
		});

		expect(response.status()).toBe(403);

		// Nothing may hand out a session, and nothing may send the caller into the
		// verification flow — that redirect is what made the original bypass work.
		expect(setCookieHeaders(response).join(';')).not.toContain(SESSION_COOKIE);
		expect(response.headers()['location'] ?? '').not.toContain('/verify-email');
	});

	test('a direct POST to verifyEmailVerificationCode mints no session', async ({
		request,
		baseURL
	}) => {
		// Second half of the original chain. There is no pending verification
		// request for the probe address, so this must fail on its own merits —
		// but the assertion that matters is that no session comes back.
		const response = await request.post('/verify-email?/verifyEmailVerificationCode', {
			headers: { origin: baseURL! },
			form: { email: PROBE_EMAIL, code: '000000' },
			maxRedirects: 0
		});

		expect(response.status()).toBeGreaterThanOrEqual(400);
		expect(setCookieHeaders(response).join(';')).not.toContain(SESSION_COOKIE);
	});

	test('a direct POST to resetPassword is rejected for an outsider', async ({
		request,
		baseURL
	}) => {
		const response = await request.post('/reset-password?/resetPassword', {
			headers: { origin: baseURL! },
			form: { email: PROBE_EMAIL },
			maxRedirects: 0
		});

		expect(response.status()).toBeGreaterThanOrEqual(400);
		expect(response.headers()['location'] ?? '').not.toContain('/verify-email');
	});

	test('the account area is closed to anonymous visitors', async ({ page }) => {
		const response = await page.goto('/account/secrets');

		// The route guard currently answers 403 rather than bouncing to /login.
		// Accept either: what matters is that the account area is never served.
		const deniedByStatus = (response?.status() ?? 0) >= 400;
		const deniedByRedirect = page.url().includes('/login');

		expect(deniedByStatus || deniedByRedirect).toBe(true);
	});
});
