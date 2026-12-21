import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';

test.describe('Authentication UI — Happy Path, Edge Cases & Mocked Errors', () => {
  let loginPage: LoginPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    await loginPage.goto();
  });

  test('login screen provides sign-in and account creation modes', async ({ page }) => {
    await loginPage.expectLoaded();
    await loginPage.switchToSignUp();
    await expect(page.getByText('Already have an account?')).toBeVisible();
  });

  test('edge case: prevents empty form submission and enforces minimum password length', async ({ page }) => {
    await loginPage.signInButton.click();
    await expect(page).toHaveURL(/\/login$/);

    const isEmailValid = await loginPage.emailInput.evaluate((el: HTMLInputElement) => el.checkValidity());
    expect(isEmailValid).toBe(false);

    await loginPage.emailInput.fill('user@example.com');
    await loginPage.passwordInput.fill('12345'); // < 8 chars
    const isPasswordValid = await loginPage.passwordInput.evaluate((el: HTMLInputElement) => el.checkValidity());
    expect(isPasswordValid).toBe(false);
    await expect(page).toHaveURL(/\/login$/);
  });

  test('edge case: XSS payload in input does not execute script or break the page', async ({ page }) => {
    const xssPayload = '<script>window.__xssExecuted = true;</script>';
    await loginPage.emailInput.fill(xssPayload);
    await loginPage.signInButton.click();

    const executed = await page.evaluate(() => Boolean((window as unknown as { __xssExecuted?: boolean }).__xssExecuted));
    expect(executed).toBe(false);
    await expect(loginPage.heading).toBeVisible();
  });

  test('error handling (mocked API): displays auth error cleanly and clears it when switching mode', async ({ page }) => {
    await page.route('**/auth/v1/token**', async (route) => {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
          msg: 'Invalid login credentials',
        }),
      });
    });

    await loginPage.signIn('wrong@example.com', 'wrong-password-123');
    await expect(loginPage.errorAlert).toBeVisible();
    await expect(loginPage.errorAlert).toContainText(/Invalid login credentials/i);

    // Switching mode should clear stale error alert
    await loginPage.switchToSignUp();
    await expect(loginPage.errorAlert).toHaveCount(0);
  });

  test('unauthenticated requests cannot access account data or processing endpoints', async ({ request }) => {
    for (const endpoint of ['/api/extract', '/api/sync-sheet', '/api/settings', '/api/invoices']) {
      const response = await request.post(endpoint, {
        data: { imageBase64: 'test', mimeType: 'image/png' },
      });

      expect([401, 503]).toContain(response.status());
    }
  });
});
