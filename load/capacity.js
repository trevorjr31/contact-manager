// Capacity (breakpoint) test: raises the REQUEST RATE until the system can't keep up, then stops
// itself. Answers "what's the maximum this setup can serve?"
//
// Unlike the load and stress tests (a fixed number of virtual users with think time, which slow
// down when the server does), this uses an open model: requests arrive on schedule whether or not
// the server is keeping up, so once it saturates, a queue builds, latency jumps, and the
// thresholds below abort the run. The highest rate that still met them is the capacity.
// Use `npm run load:analyze` on the CSV output to get that number per 10-second window.
//
// Read-only (list, search, open a contact), so it's safe to point at production.
//   MAX_RATE   top request rate in req/s (default 1600). The rate doubles each step until here.
//   STEP       duration of each step (default 1m)
//   MAX_VUS    most concurrent requests k6 may have in flight (default 1000)
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, pick, randomInt, req, SEARCH_TERMS, signIn, SORTS } from './lib.js';

const MAX_RATE = Number(__ENV.MAX_RATE || 1600);
const STEP = __ENV.STEP || '1m';
const MAX_VUS = Number(__ENV.MAX_VUS || 1000);

// 10 → 25 → 50 → 100 → 200 → 400 → … up to MAX_RATE. Each step ramps for STEP.
function rateStages() {
  const rates = [10, 25];
  while (rates[rates.length - 1] * 2 <= MAX_RATE) rates.push(rates[rates.length - 1] * 2);
  if (rates[rates.length - 1] < MAX_RATE) rates.push(MAX_RATE);
  return rates.map((target) => ({ duration: STEP, target }));
}

export const options = {
  scenarios: {
    capacity: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: MAX_VUS,
      stages: rateStages(),
    },
  },
  // The limit: stop as soon as either is crossed (checked continuously after a 20s warm-up).
  thresholds: {
    http_req_duration: [{ threshold: 'p(95)<500', abortOnFail: true, delayAbortEval: '20s' }],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '20s' }],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const session = signIn();
  // A pool of real contact ids for "open a contact" requests.
  const ids = [];
  for (let page = 1; page <= 3; page++) {
    const res = http.get(
      `${BASE_URL}/api/contacts?pageSize=100&page=${page}`,
      req(session, 'GET /contacts'),
    );
    if (res.status !== 200) throw new Error(`setup list failed: ${res.status}`);
    for (const c of res.json('items')) ids.push(c.id);
  }
  const { total, totalPages } = http
    .get(`${BASE_URL}/api/contacts?pageSize=20`, req(session, 'GET /contacts'))
    .json();
  console.log(
    `capacity test → ${BASE_URL}, ${total} contacts, rates: ${rateStages()
      .map((s) => s.target)
      .join(' → ')} req/s`,
  );
  return { session, ids, totalPages: Math.max(totalPages, 1) };
}

/** One request per iteration, so the arrival rate equals the request rate. 50% list, 30% search, 20% detail. */
export default function ({ session, ids, totalPages }) {
  const r = Math.random();
  if (r < 0.5) {
    const [sort, order] = pick(SORTS);
    const page =
      Math.random() < 0.8 ? randomInt(1, Math.min(10, totalPages)) : randomInt(1, totalPages);
    const res = http.get(
      `${BASE_URL}/api/contacts?page=${page}&pageSize=20&sort=${sort}&order=${order}`,
      req(session, 'GET /contacts'),
    );
    check(res, { 'list → 200': (x) => x.status === 200 });
  } else if (r < 0.8) {
    const res = http.get(
      `${BASE_URL}/api/contacts?q=${encodeURIComponent(pick(SEARCH_TERMS))}&pageSize=20`,
      req(session, 'GET /contacts?q'),
    );
    check(res, { 'search → 200': (x) => x.status === 200 });
  } else {
    const res = http.get(`${BASE_URL}/api/contacts/${pick(ids)}`, {
      ...req(session, 'GET /contacts/:id'),
      responseCallback: http.expectedStatuses(200, 404),
    });
    check(res, { 'detail → 200/404': (x) => x.status === 200 || x.status === 404 });
  }
}
