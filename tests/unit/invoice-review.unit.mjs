import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInvoicesCsv,
  escapeCsvCell,
  evaluateInvoiceReview,
} from "../../lib/invoice-review.js";

test.describe("lib/invoice-review.js — Needs Review & Accounting CSV Export", () => {
  test("evaluateInvoiceReview passes clean invoices with matching math", () => {
    const res = evaluateInvoiceReview({
      vendorName: "Northstar Print Co.",
      invoiceNumber: "INV-1042",
      invoiceDate: "2026-11-12",
      currency: "USD",
      subtotal: 300,
      discount: 0,
      shipping: 0,
      tax: 24,
      totalAmount: 324,
    });
    assert.equal(res.needsReview, false);
    assert.deepEqual(res.reasons, []);
  });

  test("evaluateInvoiceReview accepts discount and shipping when totals balance", () => {
    const discountInv = evaluateInvoiceReview({
      vendorName: "Peak Labs",
      invoiceNumber: "PSL-509",
      invoiceDate: "2026-11-30",
      currency: "USD",
      subtotal: 500,
      discount: 50,
      shipping: 0,
      tax: 36,
      totalAmount: 486,
    });
    assert.equal(discountInv.needsReview, false);

    const shippingInv = evaluateInvoiceReview({
      vendorName: "Metro Direct",
      invoiceNumber: "MHD-3310",
      invoiceDate: "2026-12-05",
      currency: "USD",
      subtotal: 320,
      discount: 0,
      shipping: 24.5,
      tax: 25.6,
      totalAmount: 370.1,
    });
    assert.equal(shippingInv.needsReview, false);
  });

  test("evaluateInvoiceReview flags missing fields, bad dates, zero totals, and math mismatch", () => {
    const bad = evaluateInvoiceReview({
      vendorName: "null",
      invoiceNumber: "",
      invoiceDate: "12/11/2026",
      currency: "USD",
      subtotal: 500,
      tax: 36,
      totalAmount: 486,
    });
    assert.equal(bad.needsReview, true);
    assert.ok(bad.reasons.includes("Missing vendor name"));
    assert.ok(bad.reasons.includes("Missing or invalid date"));
    assert.ok(bad.reasons.includes("Missing invoice #"));
    assert.ok(bad.reasons.some((r) => r.includes("Math mismatch")));

    const zero = evaluateInvoiceReview({
      vendorName: "Acme",
      invoiceNumber: "1",
      invoiceDate: "2026-01-01",
      totalAmount: 0,
    });
    assert.equal(zero.needsReview, true);
    assert.ok(zero.reasons.includes("Total amount is $0 or missing"));
  });

  test("evaluateInvoiceReview handles VND tolerance and invalid data objects", () => {
    assert.equal(evaluateInvoiceReview(null).needsReview, true);
    const vnd = evaluateInvoiceReview({
      vendorName: "Minh Phát",
      invoiceNumber: "HD-01",
      invoiceDate: "2026-12-20",
      currency: "VND",
      subtotal: 2450000,
      tax: 196000,
      totalAmount: 2646001,
    });
    assert.equal(vnd.needsReview, false);
  });

  test("escapeCsvCell blocks formula injection and handles quotes and nulls", () => {
    assert.equal(escapeCsvCell("null"), "");
    assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(escapeCsvCell("Acme, \"LLC\""), '"Acme, ""LLC"""');
    assert.equal(escapeCsvCell(undefined), "");
  });

  test("buildInvoicesCsv generates valid header and rows including accounting fields", () => {
    const csv = buildInvoicesCsv([
      {
        status: "exported",
        data: {
          vendorName: "Peak Software",
          invoiceNumber: "PSL-509",
          invoiceDate: "2026-11-30",
          dueDate: "2026-12-30",
          category: "Software",
          currency: "USD",
          subtotal: 500,
          discount: 50,
          shipping: 0,
          tax: 36,
          totalAmount: 486,
          paymentMethod: "Visa",
          items: [{ description: "License", quantity: 1, total: 500 }],
        },
      },
    ]);
    const rows = csv.split("\r\n");
    assert.equal(rows.length, 2);
    assert.match(rows[0], /Due Date,Vendor Name,Invoice Number,Category/);
    assert.match(rows[1], /Peak Software,PSL-509,Software,USD,500,50,0,36,486,Visa,Exported,No/);
  });
});
