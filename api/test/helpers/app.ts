import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createTestDb } from './db.js';

/** A fully wired app on a fresh, migrated test database. */
export async function createTestApp(): Promise<{
  app: FastifyInstance;
  testDb: Awaited<ReturnType<typeof createTestDb>>;
  close(): Promise<void>;
}> {
  const testDb = await createTestDb();
  const app = await buildApp(loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }), {
    mongo: testDb,
  });
  return {
    app,
    testDb,
    async close() {
      await app.close();
      await testDb.drop();
    },
  };
}
