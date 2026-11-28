import type { Db } from 'mongodb';

/**
 * Migrations run in `id` order and each runs once per database.
 *
 * Every `up` MUST be idempotent. Two instances can run migrations at the same
 * time (for example, two pods starting together), and a run that crashes
 * part-way is simply re-run. Making migrations safe to repeat avoids a
 * distributed lock: `createIndex` and `collMod` already are, and data
 * backfills must check before they write.
 */
export interface Migration {
  /** Sortable and unique, e.g. `001-contacts-collection`. Never rename once applied. */
  id: string;
  description: string;
  up(db: Db): Promise<void>;
}
