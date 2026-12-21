import { expect, type Locator, type Page } from '@playwright/test';

export class LoginPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly googleButton: Locator;
  readonly signInButton: Locator;
  readonly createAccountToggle: Locator;
  readonly createAccountSubmit: Locator;
  readonly errorAlert: Locator;
  readonly statusNotice: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading', { name: 'Sign in to your account' });
    this.emailInput = page.getByLabel('Email address');
    this.passwordInput = page.getByLabel('Password');
    this.googleButton = page.getByRole('button', { name: 'Continue with Google' });
    this.signInButton = page.getByRole('button', { name: 'Sign in', exact: true });
    this.createAccountToggle = page.getByRole('button', { name: 'Create an account' });
    this.createAccountSubmit = page.getByRole('button', { name: 'Create account', exact: true });
    this.errorAlert = page.locator('form [role="alert"]');
    this.statusNotice = page.locator('form [role="status"]');
  }

  async goto() {
    await this.page.goto('/login', { waitUntil: 'load' });
    await this.heading.waitFor({ state: 'visible' });
  }

  async expectLoaded() {
    await expect(this.heading).toBeVisible();
    await expect(this.emailInput).toBeVisible();
    await expect(this.passwordInput).toBeVisible();
    await expect(this.googleButton).toBeVisible();
  }

  async switchToSignUp() {
    await this.createAccountToggle.click();
    await expect(this.createAccountSubmit).toBeVisible();
  }

  async signIn(email: string, password: string) {
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await expect(this.emailInput).toHaveValue(email);
    await expect(this.passwordInput).toHaveValue(password);
    await this.signInButton.click();
  }
}
