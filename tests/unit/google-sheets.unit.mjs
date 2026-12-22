import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  encryptGoogleRefreshToken,
  decryptGoogleRefreshToken,
  getGoogleRedirectUri,
  buildGoogleAuthorizationUrl,
  exchangeGoogleCode,
  refreshGoogleAccessToken,
  createInvoiceSpreadsheet,
  appendInvoiceRow,
  appendInvoiceRows,
} from "../../lib/google-sheets.js";

const VALID_TEST_KEY = randomBytes(32).toString("base64");
const OAUTH_ENV = {
  GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-secret",
  GOOGLE_REDIRECT_URI: "http://localhost:3000/api/google/callback",
};

async function withEnv(overrides, fn) {
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }

  try {
    return await fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
  }
}

async function withMockFetch(mockImpl, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockImpl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test.describe("lib/google-sheets.js — Encryption & OAuth URL Builder", () => {
  test("encrypts and decrypts a Google refresh token via AES-256-GCM round-trip", async () => {
    await withEnv({ GOOGLE_TOKEN_ENCRYPTION_KEY: VALID_TEST_KEY }, () => {
      const originalToken = "1//0gTEST_REFRESH_TOKEN_VALUE_12345";
      const encrypted = encryptGoogleRefreshToken(originalToken);

      assert.notEqual(encrypted, originalToken);
      assert.equal(encrypted.split(".").length, 3);
      assert.equal(decryptGoogleRefreshToken(encrypted), originalToken);
    });
  });

  test("produces unique ciphertexts for the same token (random 12-byte IV)", async () => {
    await withEnv({ GOOGLE_TOKEN_ENCRYPTION_KEY: VALID_TEST_KEY }, () => {
      const token = "1//same-token-twice";
      const first = encryptGoogleRefreshToken(token);
      const second = encryptGoogleRefreshToken(token);

      assert.notEqual(first, second);
      assert.equal(decryptGoogleRefreshToken(first), token);
      assert.equal(decryptGoogleRefreshToken(second), token);
    });
  });

  test("rejects malformed or tampered encrypted tokens", async () => {
    await withEnv({ GOOGLE_TOKEN_ENCRYPTION_KEY: VALID_TEST_KEY }, () => {
      assert.throws(
        () => decryptGoogleRefreshToken("not-a-valid-format"),
        /Stored Google credentials are invalid/
      );

      const encrypted = encryptGoogleRefreshToken("1//secret-token");
      const parts = encrypted.split(".");
      const flipped = parts[2][0] === "A" ? "B" + parts[2].slice(1) : "A" + parts[2].slice(1);
      const tampered = [parts[0], parts[1], flipped].join(".");

      assert.throws(() => decryptGoogleRefreshToken(tampered));
    });
  });

  test("throws clear errors when encryption key is missing or wrong length", async () => {
    await withEnv({ GOOGLE_TOKEN_ENCRYPTION_KEY: undefined }, () => {
      assert.throws(
        () => encryptGoogleRefreshToken("1//token"),
        /GOOGLE_TOKEN_ENCRYPTION_KEY is not configured/
      );
    });

    await withEnv({ GOOGLE_TOKEN_ENCRYPTION_KEY: Buffer.from("too-short").toString("base64") }, () => {
      assert.throws(
        () => encryptGoogleRefreshToken("1//token"),
        /must be a base64-encoded 32-byte key/
      );
    });
  });

  test("getGoogleRedirectUri prefers GOOGLE_REDIRECT_URI and falls back to request origin", async () => {
    await withEnv({ GOOGLE_REDIRECT_URI: "https://app.example.com/api/google/callback" }, () => {
      assert.equal(
        getGoogleRedirectUri("http://localhost:3000/api/google/connect"),
        "https://app.example.com/api/google/callback"
      );
    });

    await withEnv({ GOOGLE_REDIRECT_URI: undefined }, () => {
      assert.equal(
        getGoogleRedirectUri("http://localhost:3000/api/google/connect"),
        "http://localhost:3000/api/google/callback"
      );
    });
  });

  test("buildGoogleAuthorizationUrl enforces drive.file least-privilege scope and offline consent", async () => {
    await withEnv(OAUTH_ENV, () => {
      const url = buildGoogleAuthorizationUrl({
        requestUrl: "http://localhost:3000/api/google/connect",
        state: "csrf-state-xyz",
      });

      assert.equal(url.origin, "https://accounts.google.com");
      assert.equal(url.pathname, "/o/oauth2/v2/auth");
      assert.equal(url.searchParams.get("client_id"), OAUTH_ENV.GOOGLE_CLIENT_ID);
      assert.equal(url.searchParams.get("redirect_uri"), OAUTH_ENV.GOOGLE_REDIRECT_URI);
      assert.equal(url.searchParams.get("response_type"), "code");
      assert.equal(url.searchParams.get("access_type"), "offline");
      assert.equal(url.searchParams.get("prompt"), "consent");
      assert.equal(url.searchParams.get("state"), "csrf-state-xyz");

      const scopes = url.searchParams.get("scope")?.split(" ") || [];
      assert.ok(scopes.includes("https://www.googleapis.com/auth/drive.file"));
      assert.ok(!scopes.includes("https://www.googleapis.com/auth/drive"));
    });
  });

  test("buildGoogleAuthorizationUrl throws when Google OAuth credentials are missing", async () => {
    await withEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }, () => {
      assert.throws(
        () =>
          buildGoogleAuthorizationUrl({
            requestUrl: "http://localhost:3000/api/google/connect",
            state: "state-1",
          }),
        /Google OAuth is not configured on this server/
      );
    });
  });
});

test.describe("lib/google-sheets.js — Token Exchange, Refresh & Sheets API (Mocked Fetch)", () => {
  test("exchangeGoogleCode posts authorization code and returns tokens", async () => {
    const calls = [];
    await withEnv(OAUTH_ENV, async () => {
      await withMockFetch(
        async (url, options) => {
          calls.push({ url, options });
          return jsonResponse({ access_token: "acc-123", refresh_token: "ref-456" }, 200);
        },
        async () => {
          const result = await exchangeGoogleCode({
            code: "auth-code-789",
            requestUrl: "http://localhost:3000/api/google/callback",
          });

          assert.deepEqual(result, { access_token: "acc-123", refresh_token: "ref-456" });
          assert.equal(calls.length, 1);
          assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
          assert.equal(calls[0].options.method, "POST");
          const body = calls[0].options.body.toString();
          assert.match(body, /code=auth-code-789/);
          assert.match(body, /grant_type=authorization_code/);
          assert.match(body, /client_id=test-client-id/);
        }
      );
    });
  });

  test("exchangeGoogleCode surfaces Google error descriptions and fallback errors", async () => {
    await withEnv(OAUTH_ENV, async () => {
      await withMockFetch(
        async () => jsonResponse({ error_description: "Malformed auth code." }, 400),
        async () => {
          await assert.rejects(
            () => exchangeGoogleCode({ code: "bad", requestUrl: "http://localhost:3000" }),
            /Malformed auth code\./
          );
        }
      );

      await withMockFetch(
        async () => jsonResponse({ error: "invalid_request" }, 400),
        async () => {
          await assert.rejects(
            () => exchangeGoogleCode({ code: "bad", requestUrl: "http://localhost:3000" }),
            /invalid_request/
          );
        }
      );

      await withMockFetch(
        async () => jsonResponse({}, 500),
        async () => {
          await assert.rejects(
            () => exchangeGoogleCode({ code: "bad", requestUrl: "http://localhost:3000" }),
            /Google authorization failed\./
          );
        }
      );
    });
  });

  test("refreshGoogleAccessToken returns new access token and handles revoked/failed refreshes", async () => {
    await withEnv(OAUTH_ENV, async () => {
      await withMockFetch(
        async (url, options) => {
          assert.equal(url, "https://oauth2.googleapis.com/token");
          assert.match(options.body.toString(), /grant_type=refresh_token/);
          assert.match(options.body.toString(), /refresh_token=ref-valid/);
          return jsonResponse({ access_token: "fresh-access-token" }, 200);
        },
        async () => {
          const token = await refreshGoogleAccessToken("ref-valid");
          assert.equal(token, "fresh-access-token");
        }
      );

      await withMockFetch(
        async () => jsonResponse({ error: "invalid_grant" }, 400),
        async () => {
          await assert.rejects(
            () => refreshGoogleAccessToken("ref-revoked"),
            /Google authorization expired or was revoked/
          );
        }
      );

      await withMockFetch(
        async () => jsonResponse({ error: "temporarily_unavailable" }, 503),
        async () => {
          await assert.rejects(
            () => refreshGoogleAccessToken("ref-error"),
            /Could not refresh Google authorization/
          );
        }
      );
    });
  });

  test("createInvoiceSpreadsheet creates spreadsheet with Invoices tab and writes 11 column headers", async () => {
    const calls = [];
    await withMockFetch(
      async (url, options) => {
        calls.push({ url, options });
        if (calls.length === 1) {
          return jsonResponse(
            {
              spreadsheetId: "sheet-abc-123",
              spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-abc-123/edit",
            },
            200
          );
        }
        return jsonResponse({ updatedCells: 11 }, 200);
      },
      async () => {
        const created = await createInvoiceSpreadsheet("access-token-xyz");

        assert.deepEqual(created, {
          id: "sheet-abc-123",
          url: "https://docs.google.com/spreadsheets/d/sheet-abc-123/edit",
        });

        assert.equal(calls.length, 2);
        // Call 1: POST create spreadsheet
        assert.equal(calls[0].url, "https://sheets.googleapis.com/v4/spreadsheets");
        assert.equal(calls[0].options.method, "POST");
        assert.equal(calls[0].options.headers.Authorization, "Bearer access-token-xyz");
        const createBody = JSON.parse(calls[0].options.body);
        assert.equal(createBody.properties.title, "DocuAI Invoice Records");
        assert.equal(createBody.sheets[0].properties.title, "Invoices");

        // Call 2: PUT headers A1:K1
        assert.match(calls[1].url, /\/sheet-abc-123\/values\/Invoices%21A1%3AK1\?valueInputOption=RAW$/);
        assert.equal(calls[1].options.method, "PUT");
        const headerBody = JSON.parse(calls[1].options.body);
        assert.equal(headerBody.values[0].length, 11);
        assert.equal(headerBody.values[0][0], "Timestamp");
        assert.equal(headerBody.values[0][10], "Items Breakdown");
      }
    );
  });

  test("createInvoiceSpreadsheet throws clean reconnect error on Sheets API failure (even with non-JSON body)", async () => {
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      await withMockFetch(
        async () => ({
          ok: false,
          status: 403,
          json: async () => {
            throw new Error("not json");
          },
        }),
        async () => {
          await assert.rejects(
            () => createInvoiceSpreadsheet("bad-token"),
            /Google Sheets could not complete the request/
          );
        }
      );
    } finally {
      console.error = originalConsoleError;
    }
  });

  test("appendInvoiceRow formats all 11 columns accurately and handles missing/empty fields safely", async () => {
    const calls = [];
    await withMockFetch(
      async (url, options) => {
        calls.push({ url, options });
        return jsonResponse({ updates: { updatedRows: 1 } }, 200);
      },
      async () => {
        // Case 1: Full invoice with multiple items
        await appendInvoiceRow({
          accessToken: "acc-1",
          spreadsheetId: "sheet/special-id",
          data: {
            vendorName: "Vanguard Agency",
            invoiceNumber: "INV-1042",
            invoiceDate: "2026-12-05",
            totalAmount: 550,
            currency: "USD",
            tax: 50,
            subtotal: 500,
            paymentMethod: "Credit Card",
            items: [
              { description: "Strategy", quantity: 2, total: 500 },
              { description: "", quantity: 0, total: 0 },
            ],
          },
        });

        assert.equal(calls.length, 1);
        assert.match(
          calls[0].url,
          /sheet%2Fspecial-id\/values\/Invoices%21A%3AK:append\?valueInputOption=RAW&insertDataOption=INSERT_ROWS$/
        );
        const row1 = JSON.parse(calls[0].options.body).values[0];
        assert.equal(row1.length, 11);
        assert.ok(!Number.isNaN(Date.parse(row1[0]))); // Valid ISO timestamp
        assert.deepEqual(row1.slice(1), [
          "Vanguard Agency",
          "INV-1042",
          "2026-12-05",
          550,
          "USD",
          50,
          500,
          "Credit Card",
          2,
          "Strategy (x2 = 500);  (x1 = 0)",
        ]);

        // Case 2: Minimal/missing invoice fields fallback safely
        await appendInvoiceRow({
          accessToken: "acc-1",
          spreadsheetId: "sheet-2",
          data: {},
        });

        const row2 = JSON.parse(calls[1].options.body).values[0];
        assert.deepEqual(row2.slice(1), [
          "N/A",
          "N/A",
          "N/A",
          0,
          "USD",
          0,
          0,
          "N/A",
          0,
          "",
        ]);
      }
    );
  });

  test("appendInvoiceRows sends multiple invoices in a single batch POST and rejects empty arrays", async () => {
    await assert.rejects(
      () =>
        appendInvoiceRows({
          accessToken: "acc-1",
          spreadsheetId: "sheet-batch",
          invoices: [],
        }),
      /No invoice rows were provided for export\./
    );

    const calls = [];
    await withMockFetch(
      async (url, options) => {
        calls.push({ url, options });
        return jsonResponse({ updates: { updatedRows: 3 } }, 200);
      },
      async () => {
        await appendInvoiceRows({
          accessToken: "acc-batch",
          spreadsheetId: "sheet-batch-1",
          invoices: [
            {
              id: "1",
              data: {
                vendorName: "Vendor A",
                invoiceNumber: "INV-001",
                invoiceDate: "2026-12-01",
                totalAmount: 100,
                currency: "USD",
                tax: 10,
                subtotal: 90,
                paymentMethod: "Card",
                items: [{ description: "Hosting", quantity: 1, total: 90 }],
              },
            },
            {
              id: "2",
              data: {
                vendorName: "Vendor B",
                totalAmount: 250,
                currency: "VND",
                items: [],
              },
            },
            {
              id: "3",
              data: {},
            },
          ],
        });

        // Must be exactly 1 single batch request to Google Sheets API
        assert.equal(calls.length, 1);
        assert.match(
          calls[0].url,
          /sheet-batch-1\/values\/Invoices%21A%3AK:append\?valueInputOption=RAW&insertDataOption=INSERT_ROWS$/
        );
        assert.equal(calls[0].options.headers.Authorization, "Bearer acc-batch");

        const payload = JSON.parse(calls[0].options.body);
        assert.equal(payload.values.length, 3);
        assert.equal(payload.values[0].length, 11);
        assert.equal(payload.values[0][1], "Vendor A");
        assert.equal(payload.values[0][10], "Hosting (x1 = 90)");
        assert.equal(payload.values[1][1], "Vendor B");
        assert.equal(payload.values[1][5], "VND");
        assert.equal(payload.values[2][1], "N/A");
        assert.equal(payload.values[2][4], 0);
        assert.equal(payload.values[2][5], "USD");
      }
    );
  });
});
