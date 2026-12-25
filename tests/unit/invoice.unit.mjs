import test from "node:test";
import assert from "node:assert/strict";
import {
  roundCurrency,
  toFiniteNumber,
  recalculateInvoiceTotals,
  updateInvoiceItem,
  addInvoiceItem,
  deleteInvoiceItem,
} from "../../lib/invoice.js";

test.describe("lib/invoice.js — Financial Calculations & Immutability", () => {
  test("roundCurrency rounds floating-point values cleanly to 2 decimals", () => {
    assert.equal(roundCurrency(0.1 + 0.2), 0.3);
    assert.equal(roundCurrency(19.995), 20);
    assert.equal(roundCurrency(123.454), 123.45);
    assert.equal(roundCurrency("45.678"), 45.68);
  });

  test("roundCurrency returns 0 for non-finite inputs (edge cases)", () => {
    assert.equal(roundCurrency(NaN), 0);
    assert.equal(roundCurrency(Infinity), 0);
    assert.equal(roundCurrency(-Infinity), 0);
    assert.equal(roundCurrency("not-a-number"), 0);
    assert.equal(roundCurrency(undefined), 0);
  });

  test("toFiniteNumber parses valid numbers and falls back safely", () => {
    assert.equal(toFiniteNumber(42), 42);
    assert.equal(toFiniteNumber("12.50"), 12.5);
    assert.equal(toFiniteNumber("", 99), 99);
    assert.equal(toFiniteNumber(null, 5), 5);
    assert.equal(toFiniteNumber(undefined, 7), 7);
    assert.equal(toFiniteNumber("abc", 0), 0);
    assert.equal(toFiniteNumber("bad-default-fallback"), 0);
  });

  test("recalculateInvoiceTotals sums item totals plus tax accurately", () => {
    const invoice = {
      vendorName: "Vanguard Agency",
      tax: 15.5,
      items: [
        { description: "Design", quantity: 1, unitPrice: 100.1, total: 100.1 },
        { description: "Hosting", quantity: 2, unitPrice: 25.1, total: 50.2 },
      ],
    };

    const result = recalculateInvoiceTotals(invoice);

    assert.equal(result.subtotal, 150.3);
    assert.equal(result.totalAmount, 165.8);
    // Immutability check: original object is not mutated
    assert.equal(invoice.subtotal, undefined);
  });

  test("recalculateInvoiceTotals preserves discount and shipping accurately", () => {
    const withDiscount = recalculateInvoiceTotals({
      items: [{ description: "Annual License", quantity: 1, unitPrice: 500, total: 500 }],
      discount: 50,
      tax: 36,
    });
    assert.equal(withDiscount.subtotal, 500);
    assert.equal(withDiscount.discount, 50);
    assert.equal(withDiscount.totalAmount, 486);

    const withNegDiscount = recalculateInvoiceTotals({
      items: [{ description: "Annual License", quantity: 1, unitPrice: 500, total: 500 }],
      discount: -50,
      shipping: 20,
      tax: 36,
    });
    assert.equal(withNegDiscount.discount, 50);
    assert.equal(withNegDiscount.shipping, 20);
    assert.equal(withNegDiscount.totalAmount, 506);
  });

  test("recalculateInvoiceTotals handles null, non-object, or empty/sparse items gracefully", () => {
    assert.equal(recalculateInvoiceTotals(null), null);
    assert.equal(recalculateInvoiceTotals("invalid"), "invalid");

    const result = recalculateInvoiceTotals({ tax: "10", items: null });
    assert.deepEqual(result.items, []);
    assert.equal(result.subtotal, 0);
    assert.equal(result.totalAmount, 10);

    const sparse = recalculateInvoiceTotals({ tax: 0, items: [null, { total: 25 }] });
    assert.equal(sparse.subtotal, 25);
    assert.equal(sparse.totalAmount, 25);
  });

  test("updateInvoiceItem recalculates line total, subtotal, and totalAmount when quantity or unitPrice changes", () => {
    const initial = {
      tax: 10,
      items: [
        { description: "Item A", quantity: 2, unitPrice: 50, total: 100 },
        { description: "Item B", quantity: 1, unitPrice: 20, total: 20 },
      ],
    };

    const afterQty = updateInvoiceItem(initial, 0, "quantity", 3);
    assert.equal(afterQty.items[0].total, 150);
    assert.equal(afterQty.subtotal, 170);
    assert.equal(afterQty.totalAmount, 180);
    // Original item untouched
    assert.equal(initial.items[0].quantity, 2);

    const afterPrice = updateInvoiceItem(afterQty, 1, "unitPrice", 33.33);
    assert.equal(afterPrice.items[1].total, 33.33);
    assert.equal(afterPrice.subtotal, 183.33);
    assert.equal(afterPrice.totalAmount, 193.33);
  });

  test("updateInvoiceItem updates non-numeric fields and handles missing items/prices safely", () => {
    const initial = {
      tax: 0,
      items: [{ description: "Old Name", quantity: 2, unitPrice: 50, total: 100 }],
    };

    const renamed = updateInvoiceItem(initial, 0, "description", "New Name");
    assert.equal(renamed.items[0].description, "New Name");
    assert.equal(renamed.items[0].total, 100);

    const clearedQty = updateInvoiceItem(initial, 0, "quantity", "");
    assert.equal(clearedQty.items[0].quantity, "");
    assert.equal(clearedQty.items[0].total, 100);

    const clearedPrice = updateInvoiceItem(initial, 0, "unitPrice", null);
    assert.equal(clearedPrice.items[0].unitPrice, null);
    assert.equal(clearedPrice.items[0].total, 100);

    const noItems = updateInvoiceItem({ tax: 5 }, 0, "description", "Ignored");
    assert.deepEqual(noItems.items, []);
    assert.equal(noItems.totalAmount, 5);
  });

  test("addInvoiceItem appends a default item and handles missing items array", () => {
    const initial = {
      tax: 5,
      items: [{ description: "Existing", quantity: 1, unitPrice: 40, total: 40 }],
    };

    const updated = addInvoiceItem(initial);
    assert.equal(updated.items.length, 2);
    assert.deepEqual(updated.items[1], {
      description: "New Item",
      quantity: 1,
      unitPrice: 0,
      total: 0,
    });
    assert.equal(updated.subtotal, 40);
    assert.equal(updated.totalAmount, 45);

    const fromEmpty = addInvoiceItem({ tax: 0 });
    assert.equal(fromEmpty.items.length, 1);
    assert.equal(fromEmpty.totalAmount, 0);
  });

  test("deleteInvoiceItem removes the targeted item and handles missing items array", () => {
    const initial = {
      tax: 5,
      items: [
        { description: "Item 1", quantity: 1, unitPrice: 100, total: 100 },
        { description: "Item 2", quantity: 1, unitPrice: 50, total: 50 },
      ],
    };

    const updated = deleteInvoiceItem(initial, 0);
    assert.equal(updated.items.length, 1);
    assert.equal(updated.items[0].description, "Item 2");
    assert.equal(updated.subtotal, 50);
    assert.equal(updated.totalAmount, 55);

    const fromEmpty = deleteInvoiceItem({ tax: 3 }, 0);
    assert.deepEqual(fromEmpty.items, []);
    assert.equal(fromEmpty.totalAmount, 3);
  });
});
