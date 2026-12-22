import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  computeFileHash,
  normalizeText,
  buildDuplicateKey,
} from "../../lib/invoice-duplicates.js";

test("computeFileHash returns a lowercase SHA-256 digest", () => {
  const bytes = Buffer.from("duplicate-invoice-content");
  const base64 = bytes.toString("base64");
  const expected = createHash("sha256").update(bytes).digest("hex");
  assert.equal(computeFileHash(base64), expected);
  assert.equal(computeFileHash(`data:application/pdf;base64,${base64}`), expected);
});

test("normalizeText trims, lowercases, and collapses whitespace", () => {
  assert.equal(normalizeText("  ACME   Office  "), "acme office");
  assert.equal(normalizeText("\nAlpha\t  Supply\r\n"), "alpha supply");
});

test("buildDuplicateKey normalizes matching invoice variants", () => {
  const first = buildDuplicateKey({
    vendorName: "  ACME   Office ",
    invoiceNumber: " INV-1001 ",
    invoiceDate: "2026-12-22",
    totalAmount: 125.5,
  });
  const second = buildDuplicateKey({
    vendorName: "acme office",
    invoiceNumber: "inv-1001",
    invoiceDate: "2026-12-22",
    totalAmount: "125.50",
  });
  assert.equal(first, "acme office|inv-1001|2026-12-22|125.50");
  assert.equal(second, first);
});

test("buildDuplicateKey returns null for missing business key fields", () => {
  assert.equal(buildDuplicateKey({ invoiceNumber: "INV-1", invoiceDate: "2026-12-22", totalAmount: 10 }), null);
  assert.equal(buildDuplicateKey({ vendorName: "ACME", invoiceDate: "2026-12-22", totalAmount: 10 }), null);
  assert.equal(buildDuplicateKey({ vendorName: "ACME", invoiceNumber: "N/A", invoiceDate: "2026-12-22", totalAmount: 10 }), null);
  assert.equal(buildDuplicateKey({ vendorName: "ACME", invoiceNumber: "INV-1", totalAmount: 10 }), null);
  assert.equal(buildDuplicateKey({ vendorName: "ACME", invoiceNumber: "INV-1", invoiceDate: "2026-12-22" }), null);
});
