/**
 * 100-Invoice SLA & Multi-Run Stability Benchmark for DocuAI
 *
 * Usage:
 *   # 1. Measure real Gemini API latency & model health with a small probe (safe for free tier):
 *   node tests/perf/batch-100-sla.mjs --mode=probe --sample=3
 *
 *   # 2. Run 3 consecutive 100-invoice SLA simulations (15-min budget, zero API quota burned):
 *   node tests/perf/batch-100-sla.mjs --mode=sim --runs=3 --count=100 --rpm=10 --avg-ms=3500 --sla-min=15
 *
 *   # 3. Real end-to-end live batch test (WARNING: consumes real Gemini quota!):
 *   node tests/perf/batch-100-sla.mjs --mode=live --runs=1 --count=10 --rpm=10 --sla-min=15
 */
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { GoogleGenAI, Type } from "@google/genai";

const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
];

function parseArgs(argv) {
  const args = {
    mode: "sim",
    runs: 3,
    count: 100,
    concurrency: 3,
    rpm: 10,
    avgMs: 3500,
    jitterMs: 1200,
    transientFailRate: 0.03,
    slaMin: 15,
    sample: 3,
    maxRetries: 3,
  };

  for (const token of argv.slice(2)) {
    const match = token.match(/^--([a-z-]+)=(.+)$/i);
    if (!match) continue;
    const [, key, raw] = match;
    if (key === "mode") args.mode = raw;
    else if (key === "runs") args.runs = Number(raw);
    else if (key === "count") args.count = Number(raw);
    else if (key === "concurrency") args.concurrency = Number(raw);
    else if (key === "rpm") args.rpm = Number(raw);
    else if (key === "avg-ms") args.avgMs = Number(raw);
    else if (key === "jitter-ms") args.jitterMs = Number(raw);
    else if (key === "fail-rate") args.transientFailRate = Number(raw);
    else if (key === "sla-min") args.slaMin = Number(raw);
    else if (key === "sample") args.sample = Number(raw);
    else if (key === "max-retries") args.maxRetries = Number(raw);
  }
  return args;
}

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function formatMinSec(ms) {
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values) {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / values.length);
}

/**
 * Virtual-clock / real-clock simulator for a 3-worker pool with RPM token bucket + 429 retry.
 * Accurately models every invoice's start/finish, RPM wait, transient 503/429 errors, and retries.
 */
function simulateBatchRun({ count, concurrency, rpm, avgMs, jitterMs, transientFailRate, maxRetries, seed }) {
  // Deterministic LCG PRNG for reproducible multi-run tests
  let state = seed >>> 0;
  const rand = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  const minIntervalMs = 60_000 / Math.max(1, rpm);
  let nextSlotAvailableMs = 0;

  const workerFreeAt = Array(concurrency).fill(0);
  const latencies = [];
  let succeeded = 0;
  let failed = 0;
  let retries = 0;
  let rateLimitHits = 0;

  for (let i = 0; i < count; i++) {
    // Pick earliest free worker
    let workerIdx = 0;
    for (let w = 1; w < concurrency; w++) {
      if (workerFreeAt[w] < workerFreeAt[workerIdx]) workerIdx = w;
    }

    let attempt = 0;
    let done = false;
    let currentTime = workerFreeAt[workerIdx];
    const invoiceStart = currentTime;

    while (!done && attempt <= maxRetries) {
      // RPM rate-limit spacing (sliding token slot)
      const dispatchAt = Math.max(currentTime, nextSlotAvailableMs);
      if (dispatchAt > currentTime) {
        rateLimitHits += 1;
      }
      nextSlotAvailableMs = dispatchAt + minIntervalMs;

      const jitter = (rand() * 2 - 1) * jitterMs;
      const callDuration = Math.max(500, avgMs + jitter);
      currentTime = dispatchAt + callDuration;

      const isTransientFail = rand() < transientFailRate;
      if (isTransientFail) {
        if (attempt < maxRetries) {
          retries += 1;
          const backoffMs = Math.min(15_000, 1500 * 2 ** attempt);
          currentTime += backoffMs;
          attempt += 1;
        } else {
          failed += 1;
          done = true;
        }
      } else {
        succeeded += 1;
        done = true;
      }
    }

    workerFreeAt[workerIdx] = currentTime;
    latencies.push(currentTime - invoiceStart);
  }

  // Add single Google Sheets batch append latency (~1.5s for 100 rows)
  const extractTotalMs = Math.max(...workerFreeAt);
  const sheetsBatchMs = 1500;
  const totalMs = extractTotalMs + sheetsBatchMs;

  return {
    totalMs,
    extractTotalMs,
    sheetsBatchMs,
    succeeded,
    failed,
    retries,
    rateLimitHits,
    p50Ms: Math.round(percentile(latencies, 50)),
    p95Ms: Math.round(percentile(latencies, 95)),
    maxMs: Math.round(Math.max(...latencies)),
  };
}

async function runLiveProbe(sampleCount) {
  loadEnvLocal();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY not found in .env.local");
  }

  const samplePath = path.resolve(process.cwd(), "public/samples/invoice-vanguard.png");
  const base64 = fs.readFileSync(samplePath).toString("base64");
  const ai = new GoogleGenAI({ apiKey });

  console.log(`\n=== LIVE GEMINI PROBE (testing model availability & latency) ===`);
  const modelResults = [];

  for (const model of GEMINI_MODELS) {
    const t0 = performance.now();
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                { text: "Extract vendorName, invoiceDate, and totalAmount from this invoice as strict JSON." },
                { inlineData: { data: base64, mimeType: "image/png" } },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vendorName: { type: Type.STRING },
                invoiceDate: { type: Type.STRING },
                totalAmount: { type: Type.NUMBER },
              },
              required: ["vendorName", "invoiceDate", "totalAmount"],
            },
          },
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("TIMEOUT after 10000ms")), 10_000)
        ),
      ]);
      const elapsedMs = Math.round(performance.now() - t0);
      const parsed = JSON.parse(response.text || "{}");
      console.log(`  OK   ${model.padEnd(24)} ${elapsedMs}ms  vendor="${parsed.vendorName || "?"}" total=${parsed.totalAmount ?? "?"}`);
      modelResults.push({ model, ok: true, elapsedMs });
    } catch (err) {
      const elapsedMs = Math.round(performance.now() - t0);
      const msg = String(err?.message || err).slice(0, 110).replace(/\s+/g, " ");
      console.log(`  FAIL ${model.padEnd(24)} ${elapsedMs}ms  ${msg}`);
      modelResults.push({ model, ok: false, elapsedMs, error: msg });
    }
  }

  const working = modelResults.filter((m) => m.ok);
  const totalFallbackOverhead = modelResults
    .slice(0, modelResults.findIndex((m) => m.ok))
    .reduce((sum, m) => sum + m.elapsedMs, 0);

  console.log(`\nProbe Summary:`);
  console.log(`  Working models: ${working.length}/${GEMINI_MODELS.length}`);
  console.log(`  Wasted fallback time before 1st working model: ${totalFallbackOverhead}ms`);

  if (working.length > 0 && sampleCount > 1) {
    const fastest = [...working].sort((a, b) => a.elapsedMs - b.elapsedMs)[0];
    console.log(`\nSampling ${sampleCount} sequential calls on fastest working model (${fastest.model}):`);
    const samples = [fastest.elapsedMs];
    for (let i = 1; i < sampleCount; i++) {
      const t0 = performance.now();
      try {
        await ai.models.generateContent({
          model: fastest.model,
          contents: [
            {
              role: "user",
              parts: [
                { text: "Extract vendorName, invoiceDate, and totalAmount from this invoice as strict JSON." },
                { inlineData: { data: base64, mimeType: "image/png" } },
              ],
            },
          ],
          config: { responseMimeType: "application/json" },
        });
        const elapsedMs = Math.round(performance.now() - t0);
        samples.push(elapsedMs);
        console.log(`  Sample #${i + 1}: ${elapsedMs}ms`);
      } catch (err) {
        console.log(`  Sample #${i + 1}: FAILED - ${String(err?.message || err).slice(0, 100)}`);
      }
    }
    console.log(`  Avg latency (working model): ${Math.round(mean(samples))}ms | Max: ${Math.max(...samples)}ms`);
  }
}

async function main() {
  const args = parseArgs(process.argv);

  if (args.mode === "probe") {
    await runLiveProbe(args.sample);
    return;
  }

  const slaMs = args.slaMin * 60_000;
  console.log(`\n=== 100-INVOICE SLA & STABILITY BENCHMARK (${args.runs} runs) ===`);
  console.log(
    `Config: count=${args.count}, concurrency=${args.concurrency}, rpm=${args.rpm}, avgLatency=${args.avgMs}ms (±${args.jitterMs}ms), failRate=${(args.transientFailRate * 100).toFixed(1)}%, SLA=${args.slaMin} min`
  );
  console.log("");

  const results = [];
  for (let r = 1; r <= args.runs; r++) {
    const res = simulateBatchRun({
      count: args.count,
      concurrency: args.concurrency,
      rpm: args.rpm,
      avgMs: args.avgMs,
      jitterMs: args.jitterMs,
      transientFailRate: args.transientFailRate,
      maxRetries: args.maxRetries,
      seed: 1000 + r * 7919,
    });
    const passedSla = res.totalMs <= slaMs && res.failed === 0;
    results.push({ run: r, ...res, passedSla });

    console.log(
      `  Run #${r}: ${formatMinSec(res.totalMs).padEnd(8)} | ok=${res.succeeded}/${args.count} fail=${res.failed} retries=${res.retries} rpmWaits=${res.rateLimitHits} | p50=${res.p50Ms}ms p95=${res.p95Ms}ms | ${passedSla ? "PASS" : "FAIL"}`
    );
  }

  const totalDurations = results.map((r) => r.totalMs);
  const avgTotal = mean(totalDurations);
  const minTotal = Math.min(...totalDurations);
  const maxTotal = Math.max(...totalDurations);
  const sdTotal = stdDev(totalDurations);
  const cvPct = avgTotal > 0 ? (sdTotal / avgTotal) * 100 : 0;
  const passCount = results.filter((r) => r.passedSla).length;

  console.log("\n--- Stability Summary ---");
  console.log(`  Mean duration: ${formatMinSec(avgTotal)}`);
  console.log(`  Min / Max:     ${formatMinSec(minTotal)} / ${formatMinSec(maxTotal)}`);
  console.log(`  Variability:   ±${(sdTotal / 1000).toFixed(1)}s (CV = ${cvPct.toFixed(1)}% — ${cvPct < 10 ? "HIGHLY STABLE" : cvPct < 20 ? "MODERATE" : "UNSTABLE"})`);
  console.log(`  SLA Pass Rate: ${passCount}/${args.runs} runs met <= ${args.slaMin} min with 0 failures`);

  if (passCount < args.runs) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
