// Shared helpers for the k6 load tests. k6 runs these as plain JavaScript (no npm, no Node APIs).
import http from 'k6/http';
import { check, fail } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:8090';

/** A test-only login that exists only in the load-test database (created by the load-seed step). */
export const USER = {
  email: __ENV.LOAD_USER_EMAIL || 'load@example.com',
  password: __ENV.LOAD_USER_PASSWORD || 'load-test-password-123',
};

// 409 (duplicate email) and 412 (version conflict) are correct answers in these tests, not
// failures, so they don't count toward http_req_failed.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 409, 412));

/**
 * Signs in once and returns the session cookie. Called from setup(), so every virtual user
 * shares one session. Otherwise the per-IP login limit (all VUs share one IP) would end the test.
 */
export function signIn() {
  const res = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify(USER), {
    headers: { 'content-type': 'application/json' },
    tags: { name: 'POST /auth/login' },
  });
  if (res.status !== 200) fail(`sign-in failed: HTTP ${res.status} ${res.body}`);
  const token = res.cookies.session && res.cookies.session[0] && res.cookies.session[0].value;
  if (!token) fail('sign-in returned no session cookie');
  return { cookie: `session=${token}` };
}

/**
 * Request params with the shared session and a stable `name` tag (used for per-endpoint thresholds).
 * Content-Type is only sent with a body, as the UI does: the API rejects a JSON content type with
 * an empty body (e.g. on DELETE) with 400.
 */
export function req(session, name, headers = {}) {
  const hasBody = name.startsWith('POST') || name.startsWith('PUT');
  return {
    headers: {
      cookie: session.cookie,
      ...(hasBody && { 'content-type': 'application/json' }),
      ...headers,
    },
    tags: { name },
  };
}

export const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
export const pick = (items) => items[Math.floor(Math.random() * items.length)];

/** Prefixes that match many seeded names (en/de/es/fr), plus two-word queries. */
export const SEARCH_TERMS = [
  'ma',
  'jo',
  'an',
  'ca',
  'el',
  'lu',
  'ro',
  'sa',
  'al',
  'mar',
  'jos',
  'ann',
  'mic',
  'jea',
  'gar',
  'rod',
  'mul',
  'sch',
  'dub',
  'mor',
  'lop',
  'her',
  'ber',
  'mar g',
  'jo m',
  'an s',
];

export const SORTS = [
  ['lastName', 'asc'],
  ['lastName', 'desc'],
  ['firstName', 'asc'],
  ['email', 'asc'],
  ['updatedAt', 'desc'],
  ['createdAt', 'desc'],
];

export function checkOk(res, expected, label) {
  return check(res, { [`${label} → ${expected}`]: (r) => r.status === expected });
}
