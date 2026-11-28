import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { CONTACTS_COLLECTION } from '../src/contacts/contacts.repository.js';
import { createTestApp } from './helpers/app.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const valid = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  phone: '+441234567890',
  tags: ['math', 'vip'],
};

describe('contacts API', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let app: FastifyInstance;
  // Every request is signed in unless a test overrides the cookie header.
  const req = (opts: InjectOptions) =>
    app.inject({ ...opts, headers: { cookie: ctx.cookie, ...opts.headers } });
  const create = (body: object = valid) =>
    req({ method: 'POST', url: '/api/contacts', payload: body });

  beforeAll(async () => {
    ctx = await createTestApp({
      // A deliberately failing route, to check how unexpected errors are handled.
      configure: (a) =>
        a.get('/api/__boom', async () => {
          throw new Error('secret internal detail');
        }),
    });
    app = ctx.app;
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.testDb.db.collection(CONTACTS_COLLECTION).deleteMany({});
  });

  describe('POST /api/contacts', () => {
    it('201 with Location, ETag and the created contact', async () => {
      const res = await create();
      expect(res.statusCode).toBe(201);
      const body = res.json();
      expect(body).toMatchObject({ ...valid, version: 1 });
      expect(body.id).toMatch(UUID);
      expect(body.createdAt).toMatch(ISO_UTC);
      expect(body.updatedAt).toBe(body.createdAt);
      expect(res.headers.location).toBe(`/api/contacts/${body.id}`);
      expect(res.headers.etag).toBe('"1"');
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('omitting optional fields gives no phone and empty tags', async () => {
      const res = await create({ firstName: 'Al', lastName: 'Bo', email: 'a@b.co' });
      expect(res.statusCode).toBe(201);
      expect(res.json()).not.toHaveProperty('phone');
      expect(res.json().tags).toEqual([]);
    });

    it.each([
      [{ ...valid, firstName: 'A' }, 'firstName', 'must be at least 2 characters'],
      [{ ...valid, lastName: 'x'.repeat(51) }, 'lastName', 'must be at most 50 characters'],
      [{ ...valid, firstName: ' Ada' }, 'firstName', 'must not start or end with whitespace'],
      [{ ...valid, email: 'not-an-email' }, 'email', 'must be a valid email address'],
      [{ ...valid, phone: '07700 900123' }, 'phone', 'must be in E.164 format, e.g. +14155552671'],
      [{ ...valid, tags: ['a', 'a'] }, 'tags', 'must not contain duplicates'],
      [{ ...valid, tags: ['ok', ''] }, 'tags.1', 'must be at least 1 characters'],
      [{ ...valid, tags: 'vip' }, 'tags', 'must be array'],
      [{ ...valid, version: 5 }, 'version', 'is not an allowed field'],
      [{ lastName: 'Lovelace', email: 'a@b.co' }, 'firstName', 'is required'],
    ])('422 VALIDATION_FAILED for %j', async (body, field, message) => {
      const res = await create(body);
      expect(res.statusCode).toBe(422);
      const err = res.json();
      expect(err).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Some fields are invalid' });
      expect(err.details).toContainEqual({ field, message });
      expect(err.correlationId).toBe(res.headers['x-correlation-id']);
    });

    it('reports every invalid field at once', async () => {
      const res = await create({ firstName: 'A', lastName: 'B', email: 'x' });
      expect(
        res
          .json()
          .details.map((d: { field: string }) => d.field)
          .sort(),
      ).toEqual(['email', 'firstName', 'lastName']);
    });

    it('409 DUPLICATE_EMAIL, ignoring case', async () => {
      await create();
      const res = await create({ ...valid, email: 'ADA@example.com' });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({
        code: 'DUPLICATE_EMAIL',
        details: [{ field: 'email', message: 'is already used by another contact' }],
      });
    });

    it('400 for malformed JSON', async () => {
      const res = await req({
        method: 'POST',
        url: '/api/contacts',
        headers: { 'content-type': 'application/json' },
        payload: '{"firstName":',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('INVALID_REQUEST');
    });

    it('415 for a non-JSON content type', async () => {
      const res = await req({
        method: 'POST',
        url: '/api/contacts',
        headers: { 'content-type': 'text/plain' },
        payload: 'hello',
      });
      expect(res.statusCode).toBe(415);
      expect(res.json().code).toBe('UNSUPPORTED_MEDIA_TYPE');
    });

    it('413 for an oversized body', async () => {
      const res = await create({ ...valid, firstName: 'x'.repeat(20_000) });
      expect(res.statusCode).toBe(413);
      expect(res.json().code).toBe('PAYLOAD_TOO_LARGE');
    });
  });

  describe('GET /api/contacts/:id', () => {
    it('200 with ETag', async () => {
      const created = (await create()).json();
      const res = await req({ method: 'GET', url: `/api/contacts/${created.id}` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(created);
      expect(res.headers.etag).toBe('"1"');
    });

    it('404 NOT_FOUND for an unknown id', async () => {
      const res = await req({ method: 'GET', url: `/api/contacts/${MISSING_ID}` });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('NOT_FOUND');
    });

    it('400 for a malformed id', async () => {
      const res = await req({ method: 'GET', url: '/api/contacts/not-a-uuid' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'INVALID_REQUEST' });
      expect(res.json().details[0].field).toBe('path.id');
    });
  });

  describe('GET /api/contacts', () => {
    beforeEach(async () => {
      for (const [firstName, lastName, email] of [
        ['Ada', 'Lovelace', 'ada@example.com'],
        ['Grace', 'Hopper', 'grace@navy.mil'],
        ['Alan', 'Turing', 'alan@bletchley.uk'],
        ['Anna', 'Smith', 'anna@smith.io'],
        ['Zed', 'Smith', 'zed@smith.io'],
      ]) {
        await create({ firstName, lastName, email });
      }
    });

    it('defaults: page 1, pageSize 20, sorted by lastName asc', async () => {
      const res = await req({ method: 'GET', url: '/api/contacts' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toMatchObject({ page: 1, pageSize: 20, total: 5, totalPages: 1 });
      expect(body.items.map((c: { lastName: string }) => c.lastName)).toEqual([
        'Hopper',
        'Lovelace',
        'Smith',
        'Smith',
        'Turing',
      ]);
    });

    it('paginates, searches and sorts from the query string', async () => {
      const res = await req({
        method: 'GET',
        url: '/api/contacts?q=smith&sort=firstName&order=desc&page=1&pageSize=1',
      });
      expect(res.json()).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
      expect(res.json().items[0].firstName).toBe('Zed');
    });

    it('a page past the end is an empty 200, not an error', async () => {
      const res = await req({ method: 'GET', url: '/api/contacts?page=99' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ items: [], total: 5, totalPages: 1 });
    });

    it.each([
      ['pageSize=101', 'query.pageSize', 'must be at most 100'],
      ['pageSize=0', 'query.pageSize', 'must be at least 1'],
      ['page=0', 'query.page', 'must be at least 1'],
      ['page=abc', 'query.page', 'must be integer'],
      [
        'sort=password',
        'query.sort',
        'must be one of: lastName, firstName, email, createdAt, updatedAt',
      ],
      ['order=sideways', 'query.order', 'must be one of: asc, desc'],
      [`q=${'x'.repeat(101)}`, 'query.q', 'must be at most 100 characters'],
      ['pagesize=10', 'query.pagesize', 'is not an allowed field'], // unknown parameters are rejected, which surfaces typos
    ])('400 INVALID_REQUEST for ?%s', async (qs, field, message) => {
      const res = await req({ method: 'GET', url: `/api/contacts?${qs}` });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('INVALID_REQUEST');
      expect(res.json().details).toEqual([{ field, message }]);
    });
  });

  describe('PUT /api/contacts/:id', () => {
    const put = (id: string, body: object, ifMatch?: string) =>
      req({
        method: 'PUT',
        url: `/api/contacts/${id}`,
        payload: body,
        headers: ifMatch === undefined ? {} : { 'if-match': ifMatch },
      });

    it('200 replaces the contact, bumps version and ETag', async () => {
      const c = (await create()).json();
      const res = await put(c.id, { ...valid, lastName: 'Byron', phone: undefined }, '"1"');
      expect(res.statusCode).toBe(200);
      expect(res.headers.etag).toBe('"2"');
      expect(res.json()).toMatchObject({ lastName: 'Byron', version: 2, createdAt: c.createdAt });
      expect(res.json()).not.toHaveProperty('phone');
    });

    it('428 PRECONDITION_REQUIRED without If-Match', async () => {
      const c = (await create()).json();
      const res = await put(c.id, valid);
      expect(res.statusCode).toBe(428);
      expect(res.json().code).toBe('PRECONDITION_REQUIRED');
    });

    it('412 VERSION_CONFLICT with a stale If-Match, returning the current version', async () => {
      const c = (await create()).json();
      await put(c.id, { ...valid, lastName: 'First' }, '"1"');
      const res = await put(c.id, { ...valid, lastName: 'Second' }, '"1"');
      expect(res.statusCode).toBe(412);
      expect(res.headers.etag).toBe('"2"');
      expect(res.json()).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { currentVersion: 2 },
      });
    });

    it.each(['*', 'W/"1"', '"1", "2"', '1'])('400 for unsupported If-Match %s', async (h) => {
      const c = (await create()).json();
      const res = await put(c.id, valid, h);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('INVALID_REQUEST');
    });

    it('404 for an unknown id', async () => {
      expect((await put(MISSING_ID, valid, '"1"')).statusCode).toBe(404);
    });

    it('409 when changing email to one already taken', async () => {
      await create();
      const other = (await create({ ...valid, email: 'grace@example.com' })).json();
      const res = await put(other.id, { ...valid, email: 'ada@EXAMPLE.com' }, '"1"');
      expect(res.statusCode).toBe(409);
    });

    it('validates the body before checking preconditions (422 beats 428)', async () => {
      const c = (await create()).json();
      expect((await put(c.id, { ...valid, email: 'bad' })).statusCode).toBe(422);
    });
  });

  describe('DELETE /api/contacts/:id', () => {
    const del = (id: string, ifMatch?: string) =>
      req({
        method: 'DELETE',
        url: `/api/contacts/${id}`,
        headers: ifMatch === undefined ? {} : { 'if-match': ifMatch },
      });

    it('204 with an empty body, then 404', async () => {
      const c = (await create()).json();
      const res = await del(c.id);
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe('');
      expect((await del(c.id)).statusCode).toBe(404);
    });

    it('honours If-Match when given', async () => {
      const c = (await create()).json();
      await req({
        method: 'PUT',
        url: `/api/contacts/${c.id}`,
        payload: valid,
        headers: { 'if-match': '"1"' },
      });
      expect((await del(c.id, '"1"')).statusCode).toBe(412);
      expect((await del(c.id, '"2"')).statusCode).toBe(204);
    });
  });

  describe('authentication', () => {
    it.each([
      ['GET', '/api/contacts'],
      ['POST', '/api/contacts'],
      ['GET', `/api/contacts/${MISSING_ID}`],
      ['PUT', `/api/contacts/${MISSING_ID}`],
      ['DELETE', `/api/contacts/${MISSING_ID}`],
    ] as const)('%s %s without a session is 401, before body validation', async (method, url) => {
      const res = await app.inject({
        method,
        url,
        ...((method === 'POST' || method === 'PUT') && { payload: {} }),
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('cross-cutting', () => {
    it('reuses a safe incoming correlation id', async () => {
      const res = await req({
        method: 'GET',
        url: `/api/contacts/${MISSING_ID}`,
        headers: { 'x-correlation-id': 'trace-abc.123' },
      });
      expect(res.headers['x-correlation-id']).toBe('trace-abc.123');
      expect(res.json().correlationId).toBe('trace-abc.123');
    });

    it('replaces an unsafe incoming correlation id', async () => {
      const res = await req({
        method: 'GET',
        url: '/api/health',
        headers: { 'x-correlation-id': 'bad id\nwith newline' },
      });
      expect(res.headers['x-correlation-id']).toMatch(UUID);
    });

    it('404 envelope for unknown routes', async () => {
      const res = await req({ method: 'GET', url: '/api/nope?x=1' });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({
        code: 'NOT_FOUND',
        message: 'Route GET /api/nope not found',
      });
    });

    it('500 hides internal details but keeps the correlation id', async () => {
      const res = await req({ method: 'GET', url: '/api/__boom' });
      expect(res.statusCode).toBe(500);
      expect(res.json().code).toBe('INTERNAL_ERROR');
      expect(res.body).not.toContain('secret');
      expect(res.json().correlationId).toBe(res.headers['x-correlation-id']);
    });
  });
});
