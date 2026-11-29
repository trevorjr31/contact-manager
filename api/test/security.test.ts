import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { InjectOptions } from 'fastify';
import { CONTACTS_COLLECTION } from '../src/contacts/contacts.repository.js';
import { createTestApp, TEST_USER } from './helpers/app.js';

/**
 * Injection and XSS guarantees, stated as tests so a change that loosens them fails CI.
 * NoSQL "operator injection" sends MongoDB operators ({ "$ne": null }) where a value is expected.
 * It must never reach a query: strict schemas reject non-string values and unknown fields.
 */
describe('security: NoSQL operator injection', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  const signedIn = (opts: InjectOptions) =>
    ctx.app.inject({ ...opts, headers: { cookie: ctx.cookie, ...opts.headers } });
  const login = (payload: object) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload });

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.testDb.db.collection(CONTACTS_COLLECTION).deleteMany({});
  });

  describe('login', () => {
    it.each([
      ['operator in both fields', { email: { $ne: null }, password: { $ne: null } }, 'email'],
      [
        'operator as the password of a real user',
        { email: TEST_USER.email, password: { $gt: '' } },
        'password',
      ],
      ['regex operator as the email', { email: { $regex: '.*' }, password: 'x' }, 'email'],
      [
        'an extra $where field',
        { email: TEST_USER.email, password: 'x', $where: '1 == 1' },
        '$where',
      ],
    ])('rejects %s with 422 and no session', async (_, payload, field) => {
      const res = await login(payload);
      expect(res.statusCode).toBe(422);
      expect(res.json().code).toBe('VALIDATION_FAILED');
      expect(res.json().details).toContainEqual(expect.objectContaining({ field }));
      expect(res.headers['set-cookie']).toBeUndefined();
    });
  });

  describe('contacts', () => {
    it.each([
      ['an object in the query string (q[$ne])', '/api/contacts?q%5B%24ne%5D=x', 'query.q[$ne]'],
      ['an operator as the sort field', '/api/contacts?sort=%24where', 'query.sort'],
      [
        'an operator object as the id',
        `/api/contacts/${encodeURIComponent('{"$gt":""}')}`,
        'path.id',
      ],
    ])('rejects %s with 400', async (_, url, field) => {
      const res = await signedIn({ method: 'GET', url });
      expect(res.statusCode).toBe(400);
      expect(res.json().details[0].field).toBe(field);
    });

    it('checks authentication before input: anonymous injection attempts get 401', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/contacts?sort=%24where' });
      expect(res.statusCode).toBe(401);
    });

    it.each([
      ['create', 'POST', '/api/contacts'],
      ['update', 'PUT', '/api/contacts/00000000-0000-4000-8000-000000000000'],
    ] as const)('rejects operator values on %s with 422', async (_, method, url) => {
      const res = await signedIn({
        method,
        url,
        headers: { 'if-match': '"1"' },
        payload: { firstName: { $gt: '' }, lastName: 'Lovelace', email: { $ne: null } },
      });
      expect(res.statusCode).toBe(422);
      const fields = res.json().details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['firstName', 'email']));
    });

    it('treats regex characters in search literally (no pattern injection, no ReDoS)', async () => {
      await signedIn({
        method: 'POST',
        url: '/api/contacts',
        payload: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
      });
      for (const q of ['.*', '(a+)+$', '^', '[a-z]+', '\\']) {
        const res = await signedIn({
          method: 'GET',
          url: `/api/contacts?q=${encodeURIComponent(q)}`,
        });
        expect(res.statusCode, q).toBe(200);
        expect(res.json().total, q).toBe(0);
      }
    });
  });
});

describe('security: stored XSS payloads', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  const XSS = {
    firstName: '<img src=x onerror=alert(1)>',
    lastName: '<script>alert(2)</script>',
    email: '"><svg/onload=alert(3)>@xss.test',
    tags: ['<b onclick=alert(4)>x</b>', 'javascript:alert(5)'],
  };

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('are stored and returned verbatim as JSON data, never as HTML', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/contacts',
      headers: { cookie: ctx.cookie },
      payload: XSS,
    });
    expect(created.statusCode).toBe(201);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/contacts/${created.json().id}`,
      headers: { cookie: ctx.cookie },
    });
    // The API's job is to keep the data exact; escaping is the UI's job (see web/test/xss.test.tsx).
    expect(res.json()).toMatchObject(XSS);
    // A browser must never interpret an API response as a page.
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('every response carries a CSP that forbids inline and injected scripts', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
  });
});
