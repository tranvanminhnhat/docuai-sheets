import { test, expect, type Page } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

const e2eUserEmail = process.env.E2E_USER_EMAIL;
const e2eUserPassword = process.env.E2E_USER_PASSWORD;

const SAMPLE_EXTRACTED_INVOICE = {
  success: true,
  invoiceId: '4c4a393a-1e9e-4e8d-aefe-3b4df847aa10',
  data: {
    vendorName: 'Vanguard Agency',
    invoiceNumber: 'INV-1042',
    invoiceDate: '2026-12-05',
    currency: 'USD',
    paymentMethod: 'Credit Card',
    subtotal: 500,
    tax: 50,
    totalAmount: 550,
    items: [
      { description: 'Brand Strategy', quantity: 2, unitPrice: 250, total: 500 },
    ],
  },
};

async function mockAccountBootstrap(page: Page) {
  await page.route('**/api/settings', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        settings: {
          connected: true,
          spreadsheetId: 'test-sheet-id',
          sheetViewUrl: 'https://docs.google.com/spreadsheets/d/test-sheet-id/edit',
        },
      }),
    });
  });

  await page.route('**/api/invoices', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ invoices: [] }),
    });
  });

  await page.route('**/api/billing', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        billing: {
          plan: 'free',
          planName: 'Free',
          status: 'active',
          periodMonth: '2026-12',
          used: 0,
          limit: 30,
          remaining: 30,
          canExtract: true,
          batchLimit: 5,
          minutesSaved: 0,
          pendingRequest: null,
          plans: [],
        },
      }),
    });
  });
}

test.describe('Authenticated Invoice Workflow — Happy Path & Mocked API Scenarios', () => {
  test.skip(
    !e2eUserEmail || !e2eUserPassword,
    'Set E2E_USER_EMAIL and E2E_USER_PASSWORD to a Supabase test account to run authenticated UI flows.'
  );

  let dashboard: DashboardPage;

  test.beforeEach(async ({ page }) => {
    await mockAccountBootstrap(page);
    const loginPage = new LoginPage(page);
    dashboard = new DashboardPage(page);

    await loginPage.goto();
    await loginPage.signIn(e2eUserEmail!, e2eUserPassword!);
    await dashboard.expectLoaded();
  });

  test('happy path: upload invoice, extract data, and append to Google Sheets', async ({ page }) => {
    await page.route('**/api/extract', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAMPLE_EXTRACTED_INVOICE),
      });
    });

    await page.route('**/api/sync-sheet', async (route) => {
      const payload = await route.request().postDataJSON();
      expect(payload.data.vendorName).toBe('Vanguard Agency');
      expect(payload.data.invoiceNumber).toBe('INV-1042');
      expect(payload.invoiceId).toBe(SAMPLE_EXTRACTED_INVOICE.invoiceId);

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, message: 'Row appended to Google Sheet successfully' }),
      });
    });

    await dashboard.uploadInvoice();
    await dashboard.extractData();

    await expect(dashboard.vendorField).toHaveValue('Vanguard Agency');
    await expect(page.getByText('USD550.00')).toBeVisible();

    await dashboard.exportToSheet();
  });

  test('mocking API error: handles 500 from /api/extract gracefully without crashing', async ({ page }) => {
    await page.route('**/api/extract', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Simulated Gemini service outage' }),
      });
    });

    await dashboard.uploadInvoice();
    await dashboard.extractButton.click();

    await expect(page.getByText('Simulated Gemini service outage')).toBeVisible();
    await expect(dashboard.extractButton).toBeEnabled();
  });

  test('mocking slow network: displays loading step while /api/extract is pending', async ({ page }) => {
    await page.route('**/api/extract', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAMPLE_EXTRACTED_INVOICE),
      });
    });

    await dashboard.uploadInvoice();
    await dashboard.extractButton.click();

    await expect(page.getByText(/Inspecting invoice layout with Gemini Flash/i)).toBeVisible();
    await expect(dashboard.readyToExportBadge).toBeVisible();
  });

  test('mocking export failure: displays clear error when /api/sync-sheet fails', async ({ page }) => {
    await page.route('**/api/extract', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAMPLE_EXTRACTED_INVOICE),
      });
    });

    await page.route('**/api/sync-sheet', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Google authorization expired or was revoked.' }),
      });
    });

    await dashboard.uploadInvoice();
    await dashboard.extractData();
    await dashboard.exportButton.click();

    await expect(page.getByText('Google authorization expired or was revoked.')).toBeVisible();
    await expect(dashboard.exportButton).toBeEnabled();
  });
});
