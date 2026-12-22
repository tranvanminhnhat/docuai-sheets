import { createHash } from "node:crypto";

export function computeFileHash(base64Data) {
  if (typeof base64Data !== "string" || !base64Data.trim()) {
    return null;
  }
  const encoded = base64Data.includes(",")
    ? base64Data.slice(base64Data.indexOf(",") + 1)
    : base64Data;
  const bytes = Buffer.from(encoded, "base64");
  return createHash("sha256").update(bytes).digest("hex").toLowerCase();
}

export function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildDuplicateKey(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;

  const vendorName = normalizeText(data.vendorName);
  const invoiceNumber = normalizeText(data.invoiceNumber);
  const invoiceDate = normalizeText(data.invoiceDate);
  const totalValue = data.totalAmount;
  const totalAmount = typeof totalValue === "number"
    ? totalValue
    : typeof totalValue === "string" && totalValue.trim()
      ? Number(totalValue)
      : NaN;

  if (!vendorName || !invoiceNumber || invoiceNumber === "n/a" || !invoiceDate || !Number.isFinite(totalAmount)) {
    return null;
  }

  const roundedTotal = Math.round((totalAmount + Number.EPSILON) * 100) / 100;
  return [vendorName, invoiceNumber, invoiceDate, roundedTotal.toFixed(2)].join("|");
}
