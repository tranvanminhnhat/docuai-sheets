import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

const e2eUserEmail = process.env.E2E_USER_EMAIL;
const e2eUserPassword = process.env.E2E_USER_PASSWORD;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

test.describe('Performance Tests — Page Timing & API Latency', () => {
  test('/login meets navigation & First Contentful Paint (FCP) performance budgets', async ({ page }) => {
    const start = Date.now();
    await page.goto('/login', { waitUntil: 'load' });
    const wallClockMs = Date.now() - start;

    const metrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
        loadEventMs: nav ? Math.round(nav.loadEventEnd) : 0,
        fcpMs: fcp ? Math.round(fcp.startTime) : 0,
      };
    });

    console.log('[Perf /login]', { wallClockMs, ...metrics });

    expect(wallClockMs, 'Total /login navigation should complete within 5s').toBeLessThan(5000);
    expect(metrics.domContentLoadedMs, 'DOMContentLoaded should be under 3s').toBeLessThan(3000);
    if (metrics.fcpMs > 0) {
      expect(metrics.fcpMs, 'FCP should be under 2.5s').toBeLessThan(2500);
    }
  });

  test('API burst: 20 concurrent requests to /api/settings & /api/invoices stay under p95 1000ms', async ({ request }) => {
    const endpoints = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? '/api/settings' : '/api/invoices'));

    const latencies = await Promise.all(
      endpoints.map(async (endpoint) => {
        const t0 = Date.now();
        const res = await request.get(endpoint);
        const dt = Date.now() - t0;
        expect([401, 503]).toContain(res.status());
        return dt;
      })
    );

    const avgMs = Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length);
    const p95Ms = percentile(latencies, 95);
    const maxMs = Math.max(...latencies);

    console.log('[Perf API Burst x20]', { avgMs, p95Ms, maxMs });
    expect(p95Ms, `API burst p95 latency was ${p95Ms}ms`).toBeLessThan(1000);
  });
});

test.describe('Performance Tests — Large Batch UI Responsiveness', () => {
  test.skip(
    !e2eUserEmail || !e2eUserPassword,
    'Set E2E_USER_EMAIL and E2E_USER_PASSWORD to run authenticated batch UI performance tests.'
  );

  test('queuing 200 files stays responsive and caps rendered DOM rows at 100', async ({ page }) => {
    await page.route('**/api/settings', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          settings: { connected: true, spreadsheetId: 'perf-sheet', sheetViewUrl: 'https://docs.google.com/spreadsheets/d/perf-sheet/edit' },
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
            plan: 'business',
            planName: 'Business',
            status: 'active',
            periodMonth: '2026-12',
            used: 0,
            limit: 1500,
            remaining: 1500,
            canExtract: true,
            batchLimit: 200,
            minutesSaved: 0,
            pendingRequest: null,
            plans: [],
          },
        }),
      });
    });

    const loginPage = new LoginPage(page);
    const dashboard = new DashboardPage(page);
    await loginPage.goto();
    await loginPage.signIn(e2eUserEmail!, e2eUserPassword!);
    await dashboard.expectLoaded();

    const files = Array.from({ length: 200 }, (_, i) => ({
      name: `batch-perf-${i + 1}.png`,
      mimeType: 'image/png',
      buffer: TINY_PNG,
    }));

    const t0 = Date.now();
    await dashboard.batchFileInput.setInputFiles(files);
    await expect(page.getByText('200 invoices queued')).toBeVisible();
    await expect(page.getByText('+100 more files')).toBeVisible();
    const renderMs = Date.now() - t0;

    console.log('[Perf Batch Queue 200 files]', { renderMs });
    expect(renderMs, 'Queuing and rendering 200 files should finish under 3s').toBeLessThan(3000);
  });
});
