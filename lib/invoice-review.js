/**
 * Deterministic invoice quality checks ("Needs review") and accounting CSV export.
 */

import { roundCurrency, toFiniteNumber } from "./invoice.js";

function isBlankLike(value) {
  if (typeof value !== "string") return true;
  const normalized = value.trim().toLowerCase();
  return (
    !normalized ||
    normalized === "null" ||
    normalized === "undefined" ||
    normalized === "none" ||
    normalized === "n/a"
  );
}

export function isVndCurrency(currency) {
  const c = String(currency || "").trim().toUpperCase();
  return c === "VND" || c === "₫" || c === "Đ";
}

/**
 * Checks an extracted invoice for missing key fields or math discrepancies.
 */
export function evaluateInvoiceReview(data) {
  if (!data || typeof data !== "object") {
    return { needsReview: true, reasons: ["Missing invoice data"] };
  }

  const reasons = [];

  if (isBlankLike(data.vendorName)) {
    reasons.push("Missing vendor name");
  }

  const dateStr = typeof data.invoiceDate === "string" ? data.invoiceDate.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    reasons.push("Missing or invalid date");
  }

  if (isBlankLike(data.invoiceNumber)) {
    reasons.push("Missing invoice #");
  }

  const totalAmount = toFiniteNumber(data.totalAmount, 0);
  if (totalAmount <= 0) {
    reasons.push("Total amount is $0 or missing");
  } else {
    const subtotal = toFiniteNumber(data.subtotal, 0);
    const tax = toFiniteNumber(data.tax, 0);
    const discount = Math.abs(toFiniteNumber(data.discount, 0));
    const shipping = toFiniteNumber(data.shipping, 0);
    const expectedTotal = roundCurrency(subtotal - discount + shipping + tax);
    const diff = roundCurrency(Math.abs(expectedTotal - totalAmount));
    const tolerance = isVndCurrency(data.currency) ? 1 : 0.05;

    if (subtotal > 0 && diff > tolerance) {
      const symbol = isVndCurrency(data.currency) ? "₫" : "";
      reasons.push(
        `Math mismatch (${symbol}${diff.toFixed(isVndCurrency(data.currency) ? 0 : 2)} diff)`
      );
    }
  }

  return {
    needsReview: reasons.length > 0,
    reasons,
  };
}

/**
 * Escapes CSV cell values and protects against spreadsheet formula injection.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let str = String(value);
  const normalized = str.trim().toLowerCase();
  if (normalized === "null" || normalized === "undefined") {
    return "";
  }
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CSV_HEADERS = [
  "Invoice Date",
  "Due Date",
  "Vendor Name",
  "Invoice Number",
  "Category",
  "Currency",
  "Subtotal",
  "Discount",
  "Shipping",
  "Tax",
  "Total Amount",
  "Payment Method",
  "Status",
  "Needs Review",
  "Review Notes",
  "Line Items",
];

/**
 * Builds an RFC-4180 CSV string suitable for Excel, QuickBooks Online, and Xero import.
 */
export function buildInvoicesCsv(invoices = []) {
  const lines = [CSV_HEADERS.map(escapeCsvCell).join(",")];

  for (const inv of invoices) {
    const data = inv?.data || {};
    const review = evaluateInvoiceReview(data);
    const itemsSummary = Array.isArray(data.items)
      ? data.items
          .map(
            (item) =>
              `${item?.description || ""} (x${toFiniteNumber(item?.quantity, 1)} = ${toFiniteNumber(item?.total, 0)})`
          )
          .join("; ")
      : "";

    const row = [
      data.invoiceDate || "",
      data.dueDate || "",
      data.vendorName || "",
      data.invoiceNumber || "",
      data.category || "",
      data.currency || "USD",
      toFiniteNumber(data.subtotal, 0),
      Math.abs(toFiniteNumber(data.discount, 0)),
      toFiniteNumber(data.shipping, 0),
      toFiniteNumber(data.tax, 0),
      toFiniteNumber(data.totalAmount, 0),
      data.paymentMethod || "",
      inv?.status === "exported" ? "Exported" : "Saved",
      review.needsReview ? "Yes" : "No",
      review.reasons.join("; "),
      itemsSummary,
    ];

    lines.push(row.map(escapeCsvCell).join(","));
  }

  return lines.join("\r\n");
}
