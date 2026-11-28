// Login cost: a steady stream of sign-ins. Each one runs a deliberately slow scrypt hash (about
// 32 MiB of memory), so this shows how many logins per second one instance can absorb.
// Measured locally on 1 vCPU: 5/s is comfortable (p95 about 90 ms); the ceiling is about 8/s, past
// which logins queue. Raise RATE (e.g. -e RATE=10) to find the ceiling on other hardware.
// (The load-test app raises the per-IP login limit, because every request here comes from one
// IP. The limiter itself is covered by the API tests.)
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, USER } from './lib.js';

export const options = {
  scenarios: {
    logins: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 5),
      timeUnit: '1s',
      duration: __ENV.DURATION || '30s',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:POST /auth/login}': ['p(95)<500'],
    dropped_iterations: ['count==0'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const res = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify(USER), {
    headers: { 'content-type': 'application/json' },
    tags: { name: 'POST /auth/login' },
  });
  check(res, { 'login → 200': (r) => r.status === 200 });
}
