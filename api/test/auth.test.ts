import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSigner } from 'fast-jwt';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/auth/auth.plugin.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { USERS_COLLECTION } from '../src/auth/users.repository.js';
import { cookieFrom, createTestApp, TEST_USER } from './helpers/app.js';

const DEV_SECRET = 'dev-only-insecure-jwt-secret-do-not-use-in-production';

describe('password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('correct horsE', hash)).toBe(false);
  });

  it('salts each hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('rejects malformed stored hashes instead of throwing', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
  });
});

describe('auth API', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  const login = (body: object) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: body });
  const me = (cookie?: string) =>
    ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: cookie ? { cookie } : {} });

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  describe('POST /api/auth/login', () => {
    it('200 sets a hardened session cookie and returns the user, not the token', async () => {
      const res = await login({ email: TEST_USER.email, password: TEST_USER.password });
      expect(res.statusCode).toBe(200);
      const setCookie = String(res.headers['set-cookie']);
      expect(setCookie).toMatch(/^session=[\w-]+\.[\w-]+\.[\w-]+;/);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Strict');
      expect(setCookie).toContain('Path=/api');
      expect(setCookie).toContain('Max-Age=3600');
      expect(setCookie).not.toContain('Secure'); // COOKIE_SECURE defaults to off outside production

      const body = res.json();
      expect(body.user).toEqual({
        id: expect.any(String),
        email: TEST_USER.email,
        name: TEST_USER.name,
      });
      expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(3590_000);
      expect(res.body).not.toContain(cookieFrom(res.headers['set-cookie']).split('=')[1]!);
      expect(res.body).not.toContain('passwordHash');
    });

    it('matches email ignoring case and surrounding whitespace', async () => {
      const res = await login({ email: '  TESTER@Example.com ', password: TEST_USER.password });
      expect(res.statusCode).toBe(200);
    });

    it.each([
      ['wrong password', { email: TEST_USER.email, password: 'nope' }],
      ['unknown email', { email: 'nobody@example.com', password: TEST_USER.password }],
    ])('401 INVALID_CREDENTIALS for %s, with the same message either way', async (_, body) => {
      const res = await login(body);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect',
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('422 for a missing password', async () => {
      const res = await login({ email: TEST_USER.email });
      expect(res.statusCode).toBe(422);
      expect(res.json().details).toContainEqual({ field: 'password', message: 'is required' });
    });
  });

  describe('GET /api/auth/me', () => {
    it('200 with the user and the same expiry login reported', async () => {
      const signIn = await login({ email: TEST_USER.email, password: TEST_USER.password });
      const res = await me(cookieFrom(signIn.headers['set-cookie']));
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(signIn.json());
    });

    it('401 without a cookie', async () => {
      const res = await me();
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({
        code: 'UNAUTHENTICATED',
        message: 'Please sign in to continue.',
      });
    });

    it('401 for a tampered token', async () => {
      const [name, token] = ctx.cookie.split('=') as [string, string];
      const [h, p] = token.split('.');
      expect((await me(`${name}=${h}.${p}.invalidsignature`)).statusCode).toBe(401);
    });

    it('rejects a bearer token: sessions are cookie-only', async () => {
      const token = ctx.cookie.split('=')[1]!;
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(401);
    });

    it.each([
      [
        'an expired token',
        { iss: JWT_ISSUER, aud: JWT_AUDIENCE, exp: Math.floor(Date.now() / 1000) - 10 },
        'Your session has expired. Please sign in again.',
      ],
      [
        'the wrong audience',
        { iss: JWT_ISSUER, aud: 'some-other-app' },
        'Please sign in to continue.',
      ],
      [
        'the wrong issuer',
        { iss: 'someone-else', aud: JWT_AUDIENCE },
        'Please sign in to continue.',
      ],
    ])('401 for %s', async (_, claims, message) => {
      const userId = (await me(ctx.cookie)).json().user.id;
      const sign = createSigner({ key: DEV_SECRET, algorithm: 'HS256' });
      const token = sign({ sub: userId, ...claims });
      const res = await me(`session=${token}`);
      expect(res.statusCode).toBe(401);
      expect(res.json().message).toBe(message);
    });

    it("401, and clears the cookie, once the user's account is deleted", async () => {
      const fresh = await createTestApp();
      try {
        await fresh.testDb.db.collection(USERS_COLLECTION).deleteMany({});
        const res = await fresh.app.inject({
          method: 'GET',
          url: '/api/auth/me',
          headers: { cookie: fresh.cookie },
        });
        expect(res.statusCode).toBe(401);
        expect(String(res.headers['set-cookie'])).toMatch(/^session=;.*Expires=Thu, 01 Jan 1970/);
      } finally {
        await fresh.close();
      }
    });
  });

  describe('POST /api/auth/logout', () => {
    it('204 and clears the cookie with the same attributes', async () => {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie: ctx.cookie },
      });
      expect(res.statusCode).toBe(204);
      const setCookie = String(res.headers['set-cookie']);
      expect(setCookie).toMatch(/^session=;/);
      expect(setCookie).toContain('Path=/api');
      expect(setCookie).toContain('Expires=Thu, 01 Jan 1970');
    });
  });
});

describe('login rate limiting', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    // The helper's own login uses 1 of the 3 attempts.
    ctx = await createTestApp({ env: { LOGIN_RATE_LIMIT_PER_MINUTE: '3' } });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('429 RATE_LIMITED with Retry-After once the limit is hit', async () => {
    const attempt = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: TEST_USER.email, password: 'wrong' },
      });
    expect((await attempt()).statusCode).toBe(401);
    expect((await attempt()).statusCode).toBe(401);
    const res = await attempt();
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(res.json().correlationId).toBe(res.headers['x-correlation-id']);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});
