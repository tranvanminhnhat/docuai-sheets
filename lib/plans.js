/**
 * Free-first SMB plan definitions and quota calculation helpers for DocuAI.
 */

export const PLANS = {
  free: {
    id: "free",
    name: "Free",
    monthlyPriceUsd: 0,
    monthlyLimit: 30,
    batchLimit: 5,
    features: [
      "30 invoices / month",
      "Batch upload up to 5 files",
      "Google Sheets sync",
      "Duplicate file detection",
    ],
  },
  starter: {
    id: "starter",
    name: "Starter",
    monthlyPriceUsd: 9,
    monthlyLimit: 300,
    batchLimit: 50,
    features: [
      "300 invoices / month",
      "Batch upload up to 50 files",
      "One-click Export saved",
      "2-layer duplicate protection",
    ],
  },
  business: {
    id: "business",
    name: "Business",
    monthlyPriceUsd: 29,
    monthlyLimit: 1500,
    batchLimit: 200,
    features: [
      "1,500 invoices / month",
      "Batch upload up to 200 files",
      "Priority processing queue",
      "Gmail / Drive & accounting (roadmap)",
    ],
  },
};

export const MINUTES_SAVED_PER_INVOICE = 3;

export function getCurrentPeriodMonth(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getPlanConfig(planId) {
  if (typeof planId === "string") {
    const key = planId.trim().toLowerCase();
    if (key in PLANS) return PLANS[key];
  }
  return PLANS.free;
}

export function isUpgradePlan(planId) {
  return planId === "starter" || planId === "business";
}

export function canExtractInvoice({ used = 0, limit = PLANS.free.monthlyLimit }) {
  const safeUsed = Math.max(0, Number(used) || 0);
  const safeLimit = Math.max(0, Number(limit) || 0);
  const remaining = Math.max(0, safeLimit - safeUsed);
  return {
    allowed: safeUsed < safeLimit,
    remaining,
  };
}

export function canStartBatch({ fileCount = 0, batchLimit = PLANS.free.batchLimit, remaining = 0 }) {
  if (!fileCount || fileCount <= 0) {
    return { allowed: false, reason: "empty" };
  }
  if (fileCount > batchLimit) {
    return { allowed: false, reason: "batch_limit" };
  }
  if (fileCount > remaining) {
    return { allowed: false, reason: "quota_exceeded" };
  }
  return { allowed: true, reason: null };
}

export function estimateMinutesSaved(extractedCount) {
  const count = Number(extractedCount);
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.round(count * MINUTES_SAVED_PER_INVOICE);
}
