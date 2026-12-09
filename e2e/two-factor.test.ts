import { decodeBase32IgnorePadding } from '@oslojs/encoding';
import { generateTOTP } from '@oslojs/otp';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

// Turning two-factor authentication on signs out the account's other sessions, so this
// runs with its own account (never the shared E2E_USER) and turns it off again at the end.
const email = process.env.E2E_MFA_USER_EMAIL;
const password = process.env.E2E_MFA_USER_PASSWORD;

test.describe.configure({ mode: 'serial' });
test.skip(!email || !password, 'Set E2E_MFA_USER_EMAIL and E2E_MFA_USER_PASSWORD to run.');

const TOTP_PERIOD = 30;
const currentStep = () => Math.floor(Date.now() / 1000 / TOTP_PERIOD);

let page: Page;
let secret: Uint8Array;
let backupCodes: string[];
// A code is accepted once per time step (replay protection).
let lastUsedStep = -1;

/** A fresh code from the authenticator, waiting for the next time step if needed. */
async function nextCode() {
	while (currentStep() <= lastUsedStep) await page.waitForTimeout(1000);
	lastUsedStep = currentStep();
	return generateTOTP(secret, TOTP_PERIOD, 6);
}

async function signInWithPassword() {
	await page.goto('/login');
	await page.waitForLoadState('networkidle');
	await page.getByTestId('input-email').fill(email!);
	const emailResponse = page.waitForResponse((r) => r.url().includes('?/loginWithEmail'));
	await page.getByTestId('submit-email').click();
	await emailResponse;

	await page.waitForURL('**/login/password');
	await page.waitForLoadState('networkidle');
	const emailInput = page.getByTestId('input-email');
	if (!(await emailInput.inputValue())) await emailInput.fill(email!);
	await page.getByTestId('input-password').fill(password!);
	await page.getByTestId('submit-login').click();
}

test.beforeAll(async ({ browser }) => {
	page = await browser.newPage();
});

test.afterAll(async () => {
	await page.close();
});

test('two-factor authentication is off to start with', async () => {
	await signInWithPassword();
	await page.waitForURL(/\/account/);
	expect(page.url(), 'Turn two-factor authentication off for the E2E MFA account').not.toContain(
		'/login/mfa'
	);

	await page.goto('/account/profile');
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('mfa-start')).toBeVisible();
});

test('setup asks for the password and shows a QR code', async () => {
	await page.getByTestId('mfa-start').click();
	await page.getByTestId('input-mfa-password').fill(password!);
	await page.getByTestId('submit-mfa-password').click();

	await expect(page.getByTestId('mfa-qr-code').locator('svg')).toBeVisible();
	const manualKey = await page.getByTestId('mfa-secret').innerText();
	secret = decodeBase32IgnorePadding(manualKey.replace(/\s/g, ''));
	expect(secret.length).toBeGreaterThanOrEqual(20);
});

test('a wrong code does not turn it on', async () => {
	await page.getByTestId('input-mfa-confirm-code').fill('000000');
	await page.getByTestId('submit-mfa-confirm').click();
	await expect(page.getByTestId('mfa-error')).toBeVisible();
	await expect(page.getByTestId('mfa-backup-codes')).toHaveCount(0);
});

test('a code from the app turns it on and shows the backup codes once', async () => {
	await page.getByTestId('input-mfa-confirm-code').fill(await nextCode());
	await page.getByTestId('submit-mfa-confirm').click();

	const codes = page.getByTestId('mfa-backup-codes').locator('li');
	await expect(codes).toHaveCount(10);
	backupCodes = await codes.allInnerTexts();

	await expect(page.getByTestId('mfa-done')).toBeDisabled();
	await page.getByTestId('mfa-codes-saved').click();
	await page.getByTestId('mfa-done').click();
	await expect(page.getByTestId('mfa-status-on')).toBeVisible();
});

test('signing in asks for a code after the password', async () => {
	await page.context().clearCookies();
	await signInWithPassword();
	await page.waitForURL('**/login/mfa');
	await page.waitForLoadState('networkidle');

	await page.getByTestId('input-mfa-code').fill('000000');
	await page.getByTestId('submit-mfa').click();
	await expect(page.getByTestId('mfa-error')).toBeVisible();
	expect(page.url()).toContain('/login/mfa');

	await page.getByTestId('input-mfa-code').fill(await nextCode());
	await page.getByTestId('submit-mfa').click();
	await page.waitForURL(/\/account/);
	expect(page.url()).not.toContain('/login');
});

test('a backup code signs in too', async () => {
	await page.context().clearCookies();
	await signInWithPassword();
	await page.waitForURL('**/login/mfa');
	await page.waitForLoadState('networkidle');

	await page.getByTestId('mfa-toggle-backup-code').click();
	await page.getByTestId('input-mfa-code').fill(backupCodes.shift()!);
	await page.getByTestId('submit-mfa').click();
	await page.waitForURL(/\/account/);
	expect(page.url()).not.toContain('/login');
});

test('turning it off needs the password and a code', async () => {
	await page.goto('/account/profile');
	await page.waitForLoadState('networkidle');
	await page.getByTestId('mfa-disable').click();
	await page.getByTestId('input-mfa-disable-password').fill(password!);
	await page.getByTestId('input-mfa-disable-code').fill(backupCodes.shift()!);
	await page.getByTestId('submit-mfa-disable').click();

	await expect(page.getByTestId('mfa-start')).toBeVisible();
});
