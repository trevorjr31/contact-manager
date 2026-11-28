import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoServerError } from 'mongodb';
import { migrations, pendingMigrations, runMigrations } from '../src/db/migrations/index.js';
import { createTestDb } from './helpers/db.js';

const silent = { info: () => {} };

describe('migrations', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;

  beforeAll(async () => {
    testDb = await createTestDb(); // already migrated once
  });
  afterAll(async () => {
    await testDb.drop();
  });

  it('records every migration and leaves none pending', async () => {
    expect(await pendingMigrations(testDb.db)).toEqual([]);
    const ledger = await testDb.db.collection('_migrations').find().toArray();
    expect(ledger.map((e) => e._id)).toEqual(migrations.map((m) => m.id));
  });

  it('is a no-op when re-run', async () => {
    expect(await runMigrations(testDb.db, silent)).toEqual([]);
  });

  it('migration up() is idempotent (safe for concurrent or retried runners)', async () => {
    for (const m of migrations) await m.up(testDb.db);
    for (const m of migrations) await m.up(testDb.db);
  });

  it('creates the expected indexes', async () => {
    const indexes = await testDb.db.collection('contacts').indexes();
    const byName = Object.fromEntries(indexes.map((i) => [i.name, i]));
    expect(byName['uniq_emailKey']).toMatchObject({ key: { emailKey: 1 }, unique: true });
    expect(byName['lastName_firstName_id']?.key).toEqual({
      lastNameKey: 1,
      firstNameKey: 1,
      _id: 1,
    });
    expect(byName['firstName_lastName_id']?.key).toEqual({
      firstNameKey: 1,
      lastNameKey: 1,
      _id: 1,
    });
    expect(byName['createdAt_id']?.key).toEqual({ createdAt: 1, _id: 1 });
    expect(byName['updatedAt_id']?.key).toEqual({ updatedAt: 1, _id: 1 });
  });

  it('collection validator rejects malformed documents', async () => {
    const err = await testDb.db
      .collection('contacts')
      .insertOne({ _id: 'x', firstName: 'No', email: 'bad' } as never)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MongoServerError);
    expect((err as MongoServerError).code).toBe(121); // DocumentValidationFailure
  });
});
