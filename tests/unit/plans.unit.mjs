import test from "node:test";
import assert from "node:assert/strict";
import {
  PLANS,
  getCurrentPeriodMonth,
  getPlanConfig,
  canExtractInvoice,
  canStartBatch,
  estimateMinutesSaved,
  isUpgradePlan,
} from "../../lib/plans.js";

test.describe("lib/plans.js — Free-First SMB Plans & Quota Logic", () => {
  test("defines Free, Starter ($9), and Business ($29) plans with clear limits", () => {
    assert.equal(PLANS.free.monthlyPriceUsd, 0);
    assert.equal(PLANS.free.monthlyLimit, 30);
    assert.equal(PLANS.free.batchLimit, 5);

    assert.equal(PLANS.starter.monthlyPriceUsd, 9);
    assert.equal(PLANS.starter.monthlyLimit, 300);
    assert.equal(PLANS.starter.batchLimit, 50);

    assert.equal(PLANS.business.monthlyPriceUsd, 29);
    assert.equal(PLANS.business.monthlyLimit, 1500);
    assert.equal(PLANS.business.batchLimit, 200);
  });

  test("getCurrentPeriodMonth returns UTC YYYY-MM format", () => {
    const month = getCurrentPeriodMonth(new Date("2026-12-22T21:00:00Z"));
    assert.equal(month, "2026-12");

    const jan = getCurrentPeriodMonth(new Date("2026-01-05T00:00:00Z"));
    assert.equal(jan, "2026-01");
  });

  test("getPlanConfig falls back to free for unknown or missing plans", () => {
    assert.equal(getPlanConfig("starter").id, "starter");
    assert.equal(getPlanConfig("BUSINESS").id, "business");
    assert.equal(getPlanConfig("unknown").id, "free");
    assert.equal(getPlanConfig(null).id, "free");
  });

  test("canExtractInvoice allows extraction below monthly limit and blocks at/above limit", () => {
    assert.deepEqual(canExtractInvoice({ used: 0, limit: 30 }), {
      allowed: true,
      remaining: 30,
    });
    assert.deepEqual(canExtractInvoice({ used: 29, limit: 30 }), {
      allowed: true,
      remaining: 1,
    });
    assert.deepEqual(canExtractInvoice({ used: 30, limit: 30 }), {
      allowed: false,
      remaining: 0,
    });
    assert.deepEqual(canExtractInvoice({ used: 35, limit: 30 }), {
      allowed: false,
      remaining: 0,
    });
  });

  test("canStartBatch enforces both per-batch file limit and remaining monthly quota", () => {
    // Allowed within both limits
    assert.deepEqual(canStartBatch({ fileCount: 3, batchLimit: 5, remaining: 10 }), {
      allowed: true,
      reason: null,
    });

    // Exceeds per-batch limit
    const overBatch = canStartBatch({ fileCount: 6, batchLimit: 5, remaining: 25 });
    assert.equal(overBatch.allowed, false);
    assert.equal(overBatch.reason, "batch_limit");

    // Exceeds monthly remaining quota
    const overQuota = canStartBatch({ fileCount: 4, batchLimit: 5, remaining: 2 });
    assert.equal(overQuota.allowed, false);
    assert.equal(overQuota.reason, "quota_exceeded");

    // Zero files
    const empty = canStartBatch({ fileCount: 0, batchLimit: 5, remaining: 10 });
    assert.equal(empty.allowed, false);
    assert.equal(empty.reason, "empty");
  });

  test("estimateMinutesSaved converts processed invoices into minutes saved safely", () => {
    assert.equal(estimateMinutesSaved(0), 0);
    assert.equal(estimateMinutesSaved(-5), 0);
    assert.equal(estimateMinutesSaved(10), 30);
    assert.equal(estimateMinutesSaved("15"), 45);
  });

  test("isUpgradePlan accepts only paid upgrade targets", () => {
    assert.equal(isUpgradePlan("starter"), true);
    assert.equal(isUpgradePlan("business"), true);
    assert.equal(isUpgradePlan("free"), false);
    assert.equal(isUpgradePlan("enterprise"), false);
    assert.equal(isUpgradePlan(null), false);
  });
});
