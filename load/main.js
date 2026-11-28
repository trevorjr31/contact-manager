// Main load test: a realistic mix of browsing (~80%) and editing (~20%).
//   PROFILE=smoke   1 + 1 VUs for 30s (quick sanity check, used in CI)
//   PROFILE=load    ramp to 40 browsing + 10 editing VUs, hold 3 min
//   PROFILE=stress  keep ramping (to 200 + 50 VUs) to find where the thresholds break
//   PROFILE=soak    30 + 5 VUs for SOAK_DURATION (default 30m), to catch leaks and slow drift
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, checkOk, pick, randomInt, req, SEARCH_TERMS, signIn, SORTS } from './lib.js';

const PROFILE = __ENV.PROFILE || 'smoke';

function stages(peak, hold) {
  return [
    { duration: '1m', target: peak },
    { duration: hold, target: peak },
    { duration: '30s', target: 0 },
  ];
}

const PROFILES = {
  smoke: {
    browse: { executor: 'constant-vus', vus: 1, duration: '30s' },
    edit: { executor: 'constant-vus', vus: 1, duration: '30s' },
  },
  load: {
    browse: { executor: 'ramping-vus', stages: stages(40, '3m') },
    edit: { executor: 'ramping-vus', stages: stages(10, '3m') },
  },
  stress: {
    browse: {
      executor: 'ramping-vus',
      stages: [
        { duration: '1m', target: 50 },
        { duration: '1m', target: 100 },
        { duration: '1m', target: 150 },
        { duration: '1m', target: 200 },
        { duration: '30s', target: 0 },
      ],
    },
    edit: {
      executor: 'ramping-vus',
      stages: [
        { duration: '1m', target: 12 },
        { duration: '1m', target: 25 },
        { duration: '1m', target: 38 },
        { duration: '1m', target: 50 },
        { duration: '30s', target: 0 },
      ],
    },
  },
  soak: {
    browse: { executor: 'constant-vus', vus: 30, duration: __ENV.SOAK_DURATION || '30m' },
    edit: { executor: 'constant-vus', vus: 5, duration: __ENV.SOAK_DURATION || '30m' },
  },
};

if (!PROFILES[PROFILE]) throw new Error(`Unknown PROFILE "${PROFILE}"`);

/** `gracefulRampDown` is only valid on ramping executors. */
function scenario(def, exec) {
  return { ...def, exec, ...(def.executor === 'ramping-vus' && { gracefulRampDown: '10s' }) };
}

export const options = {
  scenarios: {
    browse: scenario(PROFILES[PROFILE].browse, 'browse'),
    edit: scenario(PROFILES[PROFILE].edit, 'edit'),
  },
  // The performance targets. A run fails (non-zero exit) if any is missed.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:GET /contacts}': ['p(95)<200'],
    'http_req_duration{name:GET /contacts?q}': ['p(95)<200'],
    'http_req_duration{name:GET /contacts/:id}': ['p(95)<100'],
    'http_req_duration{name:POST /contacts}': ['p(95)<300'],
    'http_req_duration{name:PUT /contacts/:id}': ['p(95)<300'],
    'http_req_duration{name:DELETE /contacts/:id}': ['p(95)<300'],
    http_req_duration: ['p(99)<500'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const session = signIn();
  const res = http.get(`${BASE_URL}/api/contacts?pageSize=20`, req(session, 'GET /contacts'));
  if (res.status !== 200) throw new Error(`setup list failed: ${res.status}`);
  const { total, totalPages } = res.json();
  console.log(`profile=${PROFILE} target=${BASE_URL} contacts=${total}`);
  return { session, totalPages: Math.max(totalPages, 1) };
}

/** A user browsing: a list page (random page and sort), a search, then opening a contact. */
export function browse({ session, totalPages }) {
  const [sort, order] = pick(SORTS);
  // Most people stay near the first pages; some jump deep (offset pagination's worst case).
  const page =
    Math.random() < 0.8 ? randomInt(1, Math.min(10, totalPages)) : randomInt(1, totalPages);
  const list = http.get(
    `${BASE_URL}/api/contacts?page=${page}&pageSize=20&sort=${sort}&order=${order}`,
    req(session, 'GET /contacts'),
  );
  checkOk(list, 200, 'list');
  sleep(Math.random() * 1.5 + 0.5);

  const q = encodeURIComponent(pick(SEARCH_TERMS));
  const search = http.get(
    `${BASE_URL}/api/contacts?q=${q}&pageSize=20`,
    req(session, 'GET /contacts?q'),
  );
  checkOk(search, 200, 'search');
  sleep(Math.random() * 1.5 + 0.5);

  const items = (list.status === 200 && list.json('items')) || [];
  if (items.length > 0) {
    // 404 is a correct answer here: an editing VU may have deleted the contact since the list loaded.
    const detail = http.get(`${BASE_URL}/api/contacts/${pick(items).id}`, {
      ...req(session, 'GET /contacts/:id'),
      responseCallback: http.expectedStatuses(200, 404),
    });
    check(detail, { 'detail → 200 or 404': (r) => r.status === 200 || r.status === 404 });
  }
  sleep(Math.random() * 2 + 1);
}

/** A user editing: create, update with If-Match, then delete with If-Match. Leaves no data behind. */
export function edit({ session }) {
  const email = `load.${__VU}.${__ITER}.${Date.now()}@load.test`;
  const body = { firstName: 'Load', lastName: `Tester${__VU}`, email, tags: ['load'] };
  const created = http.post(
    `${BASE_URL}/api/contacts`,
    JSON.stringify(body),
    req(session, 'POST /contacts'),
  );
  if (!checkOk(created, 201, 'create')) return;
  const id = created.json('id');
  sleep(Math.random() + 0.5);

  const updated = http.put(
    `${BASE_URL}/api/contacts/${id}`,
    JSON.stringify({ ...body, lastName: `Edited${__ITER}`, phone: '+14155552671' }),
    req(session, 'PUT /contacts/:id', { 'if-match': created.headers.Etag }),
  );
  checkOk(updated, 200, 'update');
  sleep(Math.random() + 0.5);

  const removed = http.del(
    `${BASE_URL}/api/contacts/${id}`,
    null,
    req(session, 'DELETE /contacts/:id', { 'if-match': updated.headers.Etag || '"2"' }),
  );
  checkOk(removed, 204, 'delete');
  sleep(Math.random() * 2 + 1);
}
