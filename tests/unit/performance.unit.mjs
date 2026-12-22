import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { randomBytes } from "node:crypto";
import { recalculateInvoiceTotals } from "../../lib/invoice.js";
import {
  appendInvoiceRows,
  decryptGoogleRefreshToken,
  encryptGoogleRefreshToken,
} from "../../lib/google-sheets.js";

const TEST_KEY = randomBytes(32).toString("base64");

test.describe("Performance Benchmarks — Core Logic & 5,000-Row Batch", () => {
  test("recalculateInvoiceTotals handles 5,000 line items under 200ms", () => {
    const items = Array.from({ length: 5000 }, (_, i) => ({
      description: `Line item ${i + 1}`,
      quantity: 2,
      unitPrice: 12.34,
      total: 24.68,
    }));

    const start = performance.now();
    const result = recalculateInvoiceTotals({ tax: 100, items });
    const elapsedMs = performance.now() - start;

    assert.equal(result.subtotal, 123400);
    assert.equal(result.totalAmount, 123500);
    assert.ok(elapsedMs < 200, `Expected < 200ms, got ${elapsedMs.toFixed(2)}ms`);
  });

  test("AES-256-GCM encrypt + decrypt completes 1,000 round-trips under 500ms", () => {
    const prevKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
    process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = TEST_KEY;
    try {
      const sampleToken = "1//0gPERFORMANCE_BENCHMARK_REFRESH_TOKEN_VALUE";
      const start = performance.now();
      for (let i = 0; i < 1000; i++) {
        const encrypted = encryptGoogleRefreshToken(sampleToken);
        const decrypted = decryptGoogleRefreshToken(encrypted);
        assert.equal(decrypted, sampleToken);
      }
      const elapsedMs = performance.now() - start;
      assert.ok(elapsedMs < 500, `Expected < 500ms for 1,000 round-trips, got ${elapsedMs.toFixed(2)}ms`);
    } finally {
      if (prevKey === undefined) delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
      else process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = prevKey;
    }
  });

  test("appendInvoiceRows formats and serializes a maximum 5,000-invoice batch under 500ms", async () => {
    const originalFetch = globalThis.fetch;
    let payloadBytes = 0;
    let callCount = 0;

    globalThis.fetch = async (_url, options) => {
      callCount += 1;
      payloadBytes = Buffer.byteLength(options.body, "utf8");
      return {
        ok: true,
        status: 200,
        json: async () => ({ updates: { updatedRows: 5000 } }),
      };
    };

    try {
      const invoices = Array.from({ length: 5000 }, (_, i) => ({
        id: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`,
        data: {
          vendorName: `Vendor ${i + 1}`,
          invoiceNumber: `INV-${10000 + i}`,
          invoiceDate: "2026-12-22",
          totalAmount: 110,
          currency: "USD",
          tax: 10,
          subtotal: 100,
          paymentMethod: "Card",
          items: [{ description: "Cloud Service", quantity: 1, total: 100 }],
        },
      }));

      const start = performance.now();
      await appendInvoiceRows({
        accessToken: "bench-token",
        spreadsheetId: "bench-sheet",
        invoices,
      });
      const elapsedMs = performance.now() - start;

      assert.equal(callCount, 1);
      assert.ok(payloadBytes > 0);
      assert.ok(elapsedMs < 500, `Expected < 500ms for 5,000-row batch, got ${elapsedMs.toFixed(2)}ms`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
