import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { UsersRepository } from '../../src/auth/users.repository.js';
import { createTestDb } from './db.js';

/** Test-only credentials. They exist only inside each throwaway test database. */
export const TEST_USER = {
  email: 'tester@example.com',
  name: 'Test User',
  password: 'test-password-123',
};

/** Pulls `name=value` out of a Set-Cookie header, for sending back as a Cookie header. */
export function cookieFrom(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!first) throw new Error('no Set-Cookie header');
  return first.split(';')[0]!;
}

/**
 * A fully wired app on a fresh, migrated test database, with a user created and signed in.
 * `cookie` is that user's session cookie.
 */
export interface TestAppOptions {
  env?: NodeJS.ProcessEnv;
  /** Register extra (test-only) routes. Runs before the first request, after which routes are locked. */
  configure?: (app: FastifyInstance) => unknown;
}

export async function createTestApp({ env = {}, configure }: TestAppOptions = {}): Promise<{
  app: FastifyInstance;
  testDb: Awaited<ReturnType<typeof createTestDb>>;
  cookie: string;
  close(): Promise<void>;
}> {
  const testDb = await createTestDb();
  const app = await buildApp(
    loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
      ...env,
    }),
    { mongo: testDb },
  );
  configure?.(app);
  await new UsersRepository(testDb.db).upsert(TEST_USER);
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: TEST_USER.email, password: TEST_USER.password },
  });
  if (login.statusCode !== 200) throw new Error(`test login failed: ${login.body}`);
  return {
    app,
    testDb,
    cookie: cookieFrom(login.headers['set-cookie']),
    async close() {
      await app.close();
      await testDb.drop();
    },
  };
}
