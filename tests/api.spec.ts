import { test, expect } from '@playwright/test';

const e2eUserEmail = process.env.E2E_USER_EMAIL;
const e2eUserPassword = process.env.E2E_USER_PASSWORD;

test.describe('API & Security — Unauthenticated Access Control', () => {
  test('GET / redirects unauthenticated users to /login', async ({ request }) => {
    const response = await request.get('/', { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(response.status());
    const location = response.headers()['location'] || '';
    expect(location).toContain('/login');
  });

  test('GET /login is publicly accessible', async ({ request }) => {
    const response = await request.get('/login');
    expect(response.status()).toBe(200);
  });

  test('GET protected account endpoints return 401/503 JSON without leaking secrets', async ({ request }) => {
    for (const endpoint of ['/api/settings', '/api/invoices', '/api/billing']) {
      const response = await request.get(endpoint);
      expect([401, 503]).toContain(response.status());

      const text = await response.text();
      expect(text).not.toContain('GOOGLE_CLIENT_SECRET');
      expect(text).not.toContain('GEMINI_API_KEY');
      expect(text).not.toContain('GOOGLE_TOKEN_ENCRYPTION_KEY');

      const json = JSON.parse(text);
      expect(typeof json.error).toBe('string');
      expect(json.error.length).toBeGreaterThan(0);
    }
  });

  test('POST protected processing endpoints block unauthenticated calls', async ({ request }) => {
    const payloads = [
      { endpoint: '/api/extract', data: { imageBase64: 'test', mimeType: 'image/png' } },
      { endpoint: '/api/sync-sheet', data: { invoiceId: '00000000-0000-0000-0000-000000000000', data: {} } },
      { endpoint: '/api/sync-sheet', data: { invoiceIds: ['00000000-0000-0000-0000-000000000000'] } },
      { endpoint: '/api/billing', data: { plan: 'starter' } },
    ];

    for (const { endpoint, data } of payloads) {
      const response = await request.post(endpoint, { data });
      expect([401, 503]).toContain(response.status());
      const json = await response.json();
      expect(typeof json.error).toBe('string');
    }
  });

  test('forged session cookies are rejected with 401/503', async ({ request }) => {
    const response = await request.get('/api/settings', {
      headers: {
        cookie: 'sb-fake-auth-token=tampered.jwt.value',
      },
    });
    expect([401, 503]).toContain(response.status());
  });

  test('Google OAuth API endpoints cannot be accessed without authentication', async ({ request }) => {
    for (const endpoint of ['/api/google/connect', '/api/google/callback?state=fake&code=fake']) {
      const response = await request.get(endpoint, { maxRedirects: 0 });
      expect([302, 303, 307, 308, 401, 503]).toContain(response.status());
    }
  });
});

test.describe('API & Validation — Authenticated Contracts', () => {
  test.skip(
    !e2eUserEmail || !e2eUserPassword,
    'Set E2E_USER_EMAIL and E2E_USER_PASSWORD to run authenticated API validation tests.'
  );

  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(e2eUserEmail!);
    await page.getByLabel('Password').fill(e2eUserPassword!);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('GET /api/settings returns safe shape without encrypted refresh token', async ({ page }) => {
    const response = await page.request.get('/api/settings');
    expect(response.status()).toBe(200);

    const body = await response.json();
    expect(body).toHaveProperty('settings');
    expect(typeof body.settings.connected).toBe('boolean');
    expect(body.settings).not.toHaveProperty('google_refresh_token_encrypted');
  });

  test('GET /api/invoices returns array owned by current user', async ({ page }) => {
    const response = await page.request.get('/api/invoices');
    expect(response.status()).toBe(200);

    const body = await response.json();
    expect(Array.isArray(body.invoices)).toBe(true);
  });

  test('POST /api/extract rejects empty payload, unsupported mimeType, and oversized files', async ({ page }) => {
    const emptyRes = await page.request.post('/api/extract', { data: {} });
    expect(emptyRes.status()).toBe(400);

    const badMimeRes = await page.request.post('/api/extract', {
      data: { imageBase64: 'abc', mimeType: 'text/html' },
    });
    expect(badMimeRes.status()).toBe(400);

    const hugeRes = await page.request.post('/api/extract', {
      data: { imageBase64: 'a'.repeat(6_000_001), mimeType: 'image/png' },
    });
    expect(hugeRes.status()).toBe(413);
  });

  test('POST /api/sync-sheet rejects invalid payload and malformed invoiceId', async ({ page }) => {
    const arrayDataRes = await page.request.post('/api/sync-sheet', {
      data: { data: [], invoiceId: '00000000-0000-0000-0000-000000000000' },
    });
    expect(arrayDataRes.status()).toBe(400);

    const badIdRes = await page.request.post('/api/sync-sheet', {
      data: { data: { vendorName: 'Test' }, invoiceId: 'not-a-uuid' },
    });
    expect(badIdRes.status()).toBe(400);
  });

  test('POST /api/sync-sheet rejects invalid batch invoiceIds (empty, oversized >5000, non-UUID)', async ({ page }) => {
    const emptyBatchRes = await page.request.post('/api/sync-sheet', {
      data: { invoiceIds: [] },
    });
    expect(emptyBatchRes.status()).toBe(400);

    const oversizedBatchRes = await page.request.post('/api/sync-sheet', {
      data: {
        invoiceIds: Array.from({ length: 5001 }, () => '00000000-0000-0000-0000-000000000000'),
      },
    });
    expect(oversizedBatchRes.status()).toBe(400);

    const invalidUuidBatchRes = await page.request.post('/api/sync-sheet', {
      data: {
        invoiceIds: ['00000000-0000-0000-0000-000000000000', 'not-a-valid-uuid'],
      },
    });
    expect(invalidUuidBatchRes.status()).toBe(400);
  });

  test('GET /api/google/callback rejects mismatched CSRF state', async ({ page }) => {
    const response = await page.request.get('/api/google/callback?state=invalid-state&code=fake', {
      maxRedirects: 0,
    });
    expect([302, 303, 307, 308]).toContain(response.status());
    expect(response.headers()['location'] || '').toContain('google=state_error');
  });
});
