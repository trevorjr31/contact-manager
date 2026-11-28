import { randomUUID } from 'node:crypto';
import { connectMongo, type Mongo } from '../../src/db/mongo.js';
import { runMigrations } from '../../src/db/migrations/index.js';

const silent = { info: () => {} };

/**
 * A fresh, migrated database per test file, on the MongoDB at
 * `MONGO_TEST_URL` (default: the docker-compose instance). Tests run against
 * the real engine and version used in production, because uniqueness,
 * validators and query plans are what these tests check, and a fake wouldn't
 * prove them.
 */
export async function createTestDb(): Promise<Mongo & { drop(): Promise<void> }> {
  const base = process.env.MONGO_TEST_URL ?? 'mongodb://localhost:27017';
  const url = new URL(base);
  url.pathname = `/contacts_test_${randomUUID().slice(0, 8)}`;
  const mongo = await connectMongo(url.toString());
  await runMigrations(mongo.db, silent);
  return {
    ...mongo,
    async drop() {
      await mongo.db.dropDatabase();
      await mongo.client.close();
    },
  };
}
