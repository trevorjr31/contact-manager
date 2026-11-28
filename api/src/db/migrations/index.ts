import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import { contactsCollection } from './001-contacts-collection.js';
import { usersCollection } from './002-users-collection.js';
import type { Migration } from './types.js';

export type { Migration };

/** Every migration, in order. Append new ones here; never edit or reorder applied ones. */
export const migrations: readonly Migration[] = [contactsCollection, usersCollection];

const LEDGER = '_migrations';

interface LedgerEntry {
  _id: string;
  description: string;
  appliedAt: Date;
}

export interface MigrationLogger {
  info(obj: object, msg: string): void;
}

/** Applies pending migrations in order. Returns the ids that this run applied. */
export async function runMigrations(
  db: Db,
  logger: MigrationLogger,
  list: readonly Migration[] = migrations,
): Promise<string[]> {
  const ids = list.map((m) => m.id);
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate migration id');
  if ([...ids].sort().join() !== ids.join()) throw new Error('Migrations are not in id order');

  const ledger = db.collection<LedgerEntry>(LEDGER);
  const done = new Set(
    (await ledger.find({}, { projection: { _id: 1 } }).toArray()).map((e) => e._id),
  );

  const applied: string[] = [];
  for (const m of list) {
    if (done.has(m.id)) continue;
    logger.info({ migration: m.id }, `applying migration: ${m.description}`);
    await m.up(db);
    try {
      await ledger.insertOne({ _id: m.id, description: m.description, appliedAt: new Date() });
    } catch (err) {
      // A concurrent runner recorded it first. That's fine, because `up` is idempotent.
      if (!(err instanceof MongoServerError && err.code === 11000)) throw err;
    }
    applied.push(m.id);
  }
  return applied;
}

/** Ids of migrations that are known but not yet recorded in this database. */
export async function pendingMigrations(
  db: Db,
  list: readonly Migration[] = migrations,
): Promise<string[]> {
  const done = new Set(
    (
      await db
        .collection<LedgerEntry>(LEDGER)
        .find({}, { projection: { _id: 1 } })
        .toArray()
    ).map((e) => e._id),
  );
  return list.filter((m) => !done.has(m.id)).map((m) => m.id);
}
