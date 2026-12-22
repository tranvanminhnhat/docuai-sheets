import { test, expect, type Page } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

const e2eUserEmail = process.env.E2E_USER_EMAIL;
const e2eUserPassword = process.env.E2E_USER_PASSWORD;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function makeInvoiceFiles(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    name: `invoice-${index + 1}.png`,
    mimeType: 'image/png',
    buffer: TINY_PNG,
  }));
}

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

test.describe('Batch Invoice Processing — UI, Concurrency & Batch Export', () => {
  test.skip(
    !e2eUserEmail || !e2eUserPassword,
    'Set E2E_USER_EMAIL and E2E_USER_PASSWORD to a Supabase test account to run batch processing UI tests.'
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

  test('happy path: queues 3 invoices, extracts all, and exports in one batch request', async ({ page }) => {
    let extractCallCount = 0;
    let syncCallCount = 0;
    let syncedInvoiceIds: string[] = [];

    await page.route('**/api/extract', async (route) => {
      extractCallCount += 1;
      const body = await route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          invoiceId: `00000000-0000-0000-0000-00000000000${extractCallCount}`,
          data: {
            vendorName: body.fileName,
            invoiceNumber: `INV-${extractCallCount}`,
            invoiceDate: '2026-12-22',
            currency: 'USD',
            subtotal: 100,
            tax: 10,
            totalAmount: 110,
            items: [{ description: 'Item', quantity: 1, unitPrice: 100, total: 100 }],
          },
        }),
      });
    });

    await page.route('**/api/sync-sheet', async (route) => {
      syncCallCount += 1;
      const body = await route.request().postDataJSON();
      syncedInvoiceIds = body.invoiceIds || [];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          exported: syncedInvoiceIds.length,
          missing: 0,
          message: `${syncedInvoiceIds.length} rows appended to Google Sheet successfully`,
        }),
      });
    });

    await dashboard.batchFileInput.setInputFiles(makeInvoiceFiles(3));
    await expect(page.getByText('3 invoices queued')).toBeVisible();

    await dashboard.extractAllButton.click();
    await expect(page.getByText('3 completed · 0 failed')).toBeVisible();

    await dashboard.exportBatchButton.click();
    await expect(page.getByText(/3 rows appended to Google Sheet successfully/i)).toBeVisible();
    expect(syncCallCount).toBe(1);
    expect(syncedInvoiceIds).toHaveLength(3);
  });

  test('partial failure: shows failed count and exports only completed invoices', async ({ page }) => {
    const exportedIds: string[] = [];

    await page.route('**/api/extract', async (route) => {
      const body = await route.request().postDataJSON();
      if (body.fileName === 'invoice-2.png') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Gemini temporary error' }),
        });
        return;
      }
      const id =
        body.fileName === 'invoice-1.png'
          ? '11111111-1111-1111-1111-111111111111'
          : '33333333-3333-3333-3333-333333333333';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          invoiceId: id,
          data: { vendorName: body.fileName, totalAmount: 50, currency: 'USD', items: [] },
        }),
      });
    });

    await page.route('**/api/sync-sheet', async (route) => {
      const body = await route.request().postDataJSON();
      exportedIds.push(...(body.invoiceIds || []));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          exported: body.invoiceIds.length,
          message: `${body.invoiceIds.length} rows appended to Google Sheet successfully`,
        }),
      });
    });

    await dashboard.batchFileInput.setInputFiles(makeInvoiceFiles(3));
    await dashboard.extractAllButton.click();

    await expect(page.getByText('2 completed · 1 failed')).toBeVisible();
    await expect(page.getByText(/1 file\(s\) failed/i)).toBeVisible();

    await dashboard.exportBatchButton.click();
    expect(exportedIds.sort()).toEqual([
      '11111111-1111-1111-1111-111111111111',
      '33333333-3333-3333-3333-333333333333',
    ]);
  });

  test('concurrency guard: processes at most 3 files simultaneously', async ({ page }) => {
    let inFlight = 0;
    let maxInFlight = 0;

    await page.route('**/api/extract', async (route) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 150));
      inFlight -= 1;

      const body = await route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          invoiceId: '22222222-2222-2222-2222-222222222222',
          data: { vendorName: body.fileName, totalAmount: 10, currency: 'USD', items: [] },
        }),
      });
    });

    await dashboard.batchFileInput.setInputFiles(makeInvoiceFiles(5));
    await dashboard.extractAllButton.click();

    await expect(page.getByText('5 completed · 0 failed')).toBeVisible();
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });

  test('clear batch asks for confirmation and resets queue when confirmed', async ({ page }) => {
    await dashboard.batchFileInput.setInputFiles(makeInvoiceFiles(2));
    await expect(page.getByText('2 invoices queued')).toBeVisible();

    await dashboard.clearBatchButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Clear batch queue?');

    // Cancel keeps the queue intact
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('2 invoices queued')).toBeVisible();

    // Confirm clears the queue
    await dashboard.clearBatchButton.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear batch' }).click();
    await expect(page.getByText('2 invoices queued')).toHaveCount(0);
    await expect(dashboard.extractAllButton).toHaveCount(0);
  });
});
