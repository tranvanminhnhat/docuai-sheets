/**
 * Financial calculation and immutable invoice item helpers for DocuAI.
 */

export function roundCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function toFiniteNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const num = typeof value === "number" ? value : parseFloat(String(value));
  return Number.isFinite(num) ? num : fallback;
}

export function recalculateInvoiceTotals(invoice) {
  if (!invoice || typeof invoice !== "object") return invoice;
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + toFiniteNumber(item?.total, 0), 0)
  );
  const discount = Math.abs(toFiniteNumber(invoice.discount, 0));
  const shipping = toFiniteNumber(invoice.shipping, 0);
  const tax = toFiniteNumber(invoice.tax, 0);
  const totalAmount = roundCurrency(subtotal - discount + shipping + tax);

  return {
    ...invoice,
    items,
    subtotal,
    discount,
    shipping,
    totalAmount,
  };
}

export function updateInvoiceItem(invoice, index, field, value) {
  const currentItems = Array.isArray(invoice?.items) ? invoice.items : [];
  const nextItems = currentItems.map((item, i) => {
    if (i !== index) return item;

    const updatedItem = { ...item, [field]: value };

    if (field === "quantity" || field === "unitPrice") {
      const hasQty =
        updatedItem.quantity !== null &&
        updatedItem.quantity !== undefined &&
        updatedItem.quantity !== "";
      const hasPrice =
        updatedItem.unitPrice !== null &&
        updatedItem.unitPrice !== undefined &&
        updatedItem.unitPrice !== "";

      if (hasQty && hasPrice) {
        const q = toFiniteNumber(updatedItem.quantity, 0);
        const p = toFiniteNumber(updatedItem.unitPrice, 0);
        updatedItem.total = roundCurrency(q * p);
      }
    }

    return updatedItem;
  });

  return recalculateInvoiceTotals({
    ...invoice,
    items: nextItems,
  });
}

export function addInvoiceItem(invoice) {
  const currentItems = Array.isArray(invoice?.items) ? invoice.items : [];
  return recalculateInvoiceTotals({
    ...invoice,
    items: [
      ...currentItems,
      {
        description: "New Item",
        quantity: 1,
        unitPrice: 0,
        total: 0,
      },
    ],
  });
}

export function deleteInvoiceItem(invoice, index) {
  const currentItems = Array.isArray(invoice?.items) ? invoice.items : [];
  return recalculateInvoiceTotals({
    ...invoice,
    items: currentItems.filter((_, i) => i !== index),
  });
}
