import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createTestApp } from './helpers/app.js';

const HTML = { accept: 'text/html,application/xhtml+xml' };

describe('serving the built UI (STATIC_DIR)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'contacts-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
    ctx = await createTestApp({ env: { STATIC_DIR: dir } });
  });
  afterAll(async () => {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves index.html at / and never caches it', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/', headers: HTML });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('<div id="root">');
  });

  it('serves the SPA shell for client-side routes', async () => {
    for (const url of ['/contacts', '/contacts/123/edit', '/login?next=%2Fcontacts']) {
      const res = await ctx.app.inject({ method: 'GET', url, headers: HTML });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain('<div id="root">');
    }
  });

  it('caches content-hashed assets for a year as immutable', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('still answers unknown API paths with the JSON 404 envelope', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/nope', headers: HTML });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('returns 404 (not the shell) for a missing asset requested by a script', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/assets/missing.js',
      headers: { accept: '*/*' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('keeps API responses uncacheable', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('refuses to start if STATIC_DIR has no index.html', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'contacts-empty-'));
    try {
      await expect(createTestApp({ env: { STATIC_DIR: empty } })).rejects.toThrow(/no index\.html/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('security headers', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    ctx = await createTestApp({ env: { API_DOCS_ENABLED: 'true' } });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('sends a strict CSP and the standard hardening headers', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toBeUndefined(); // only in production
  });

  it("leaves the Swagger UI's own CSP in charge of /api/docs", async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/docs/' });
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-security-policy'] ?? '')).not.toContain(
      "frame-ancestors 'none'",
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('TRUST_PROXY', () => {
  it.each([
    [undefined, false],
    ['false', false],
    ['true', true],
    ['1', 1],
    ['10.0.0.0/8,127.0.0.1', '10.0.0.0/8,127.0.0.1'],
  ])('%j → %j', (raw, expected) => {
    expect(
      loadConfig({ NODE_ENV: 'test', ...(raw !== undefined && { TRUST_PROXY: raw }) }).trustProxy,
    ).toEqual(expected);
  });

  it('uses X-Forwarded-For from a trusted proxy as the client IP', async () => {
    const ctx = await createTestApp({
      env: { TRUST_PROXY: '1' },
      configure: (a) => a.get('/api/__ip', async (req) => ({ ip: req.ip })),
    });
    try {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/api/__ip',
        headers: { 'x-forwarded-for': '203.0.113.7' },
      });
      expect(res.json()).toEqual({ ip: '203.0.113.7' });
    } finally {
      await ctx.close();
    }
  });
});
