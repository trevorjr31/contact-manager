// Contention test: many users saving the SAME contact at once. Optimistic concurrency should
// turn the races into clean 412 conflicts. No 5xx, and no lost updates: every successful save
// must move the version up by exactly one from the version that save was based on.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, req, signIn } from './lib.js';

const saved = new Counter('saves_ok');
const conflicts = new Counter('saves_conflict');

export const options = {
  scenarios: {
    contention: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 30),
      duration: __ENV.DURATION || '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // 412 is expected, not a failure (see lib.js)
    checks: ['rate==1'],
    saves_ok: ['count>0'],
  },
};

export function setup() {
  const session = signIn();
  const created = http.post(
    `${BASE_URL}/api/contacts`,
    JSON.stringify({ firstName: 'Hot', lastName: 'Contact', email: `hot.${Date.now()}@load.test` }),
    req(session, 'POST /contacts'),
  );
  if (created.status !== 201) throw new Error(`setup create failed: ${created.status}`);
  return { session, id: created.json('id') };
}

export default function ({ session, id }) {
  const current = http.get(`${BASE_URL}/api/contacts/${id}`, req(session, 'GET /contacts/:id'));
  const base = current.json('version');
  const res = http.put(
    `${BASE_URL}/api/contacts/${id}`,
    JSON.stringify({
      firstName: 'Hot',
      lastName: `VU${__VU}-${__ITER}`,
      email: current.json('email'),
    }),
    req(session, 'PUT /contacts/:id', { 'if-match': `"${base}"` }),
  );
  if (res.status === 200) {
    saved.add(1);
    check(res, {
      'a successful save increments the version by exactly 1': (r) =>
        r.json('version') === base + 1,
    });
  } else {
    conflicts.add(1);
    check(res, {
      'a lost race is a clean 412 VERSION_CONFLICT': (r) =>
        r.status === 412 && r.json('code') === 'VERSION_CONFLICT',
    });
  }
}

export function teardown({ session, id }) {
  http.del(`${BASE_URL}/api/contacts/${id}`, null, req(session, 'DELETE /contacts/:id'));
}
