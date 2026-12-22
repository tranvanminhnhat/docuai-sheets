/**
 * k6 Load Test Script for DocuAI
 *
 * Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/
 * Run against local:
 *   k6 run tests/perf/load-test.js
 * Run against Vercel production:
 *   k6 run -e BASE_URL=https://docuai-sheets.vercel.app tests/perf/load-test.js
 */
import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

export const options = {
  stages: [
    { duration: "10s", target: 10 }, // Ramp up to 10 virtual users
    { duration: "20s", target: 20 }, // Sustain 20 concurrent users
    { duration: "10s", target: 0 },  // Ramp down
  ],
  thresholds: {
    http_req_duration: ["p(95)<1500"], // 95% of requests under 1.5s
    http_req_failed: ["rate<0.01"],    // < 1% unexpected transport/5xx failures
  },
};

export default function () {
  // 1. Public login page load
  const loginRes = http.get(`${BASE_URL}/login`);
  check(loginRes, {
    "GET /login returns 200": (r) => r.status === 200,
    "GET /login < 1500ms": (r) => r.timings.duration < 1500,
  });

  // 2. Auth guard check on protected API (expects 401 — mark 401 as expected status)
  const settingsRes = http.get(`${BASE_URL}/api/settings`, {
    responseCallback: http.expectedStatuses(401),
  });
  check(settingsRes, {
    "GET /api/settings blocks unauth with 401": (r) => r.status === 401,
    "GET /api/settings < 800ms": (r) => r.timings.duration < 800,
  });

  sleep(0.5);
}
