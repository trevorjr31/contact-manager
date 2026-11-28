/**
 * Generates realistic fake contacts for local development and demos.
 * The same `seed` and `refDate` always produce the same data.
 */
import { Faker, base, de, en, es, fr } from '@faker-js/faker';
import { MongoBulkWriteError, type Db } from 'mongodb';
import {
  buildContactDoc,
  type ContactDoc,
  type ContactInput,
} from '../src/contacts/contact.model.js';
import { CONTACTS_COLLECTION } from '../src/contacts/contacts.repository.js';
import { UsersRepository, type User } from '../src/auth/users.repository.js';

/** Demo login, also documented in the README. Override with SEED_USER_EMAIL / SEED_USER_PASSWORD. */
export const DEMO_USER = {
  email: process.env.SEED_USER_EMAIL || 'demo@example.com',
  name: 'Demo User',
  password: process.env.SEED_USER_PASSWORD || 'contacts-demo-password',
};

/** Creates the demo user, or resets their password. Safe to run repeatedly. */
export function seedDemoUser(db: Db, user = DEMO_USER): Promise<User> {
  return new UsersRepository(db).upsert(user);
}

export interface GenerateOptions {
  count: number;
  seed: number;
  /** Timestamps fall in the year before this date. Fixed in tests, so output doesn't drift day to day. */
  refDate?: Date;
}

export const SEED_TAGS = ['family', 'friend', 'work', 'client', 'supplier', 'vip', 'gym', 'school'];

/**
 * Deliberate exact-name duplicates (different emails). They show that the
 * `_id` tie-breaker keeps sort order stable when names are identical.
 */
const PLANTED_NAMES: readonly [string, string][] = [
  ['Alex', 'Morgan'],
  ['Alex', 'Morgan'],
  ['Alex', 'Morgan'],
  ['Sam', 'Lee'],
  ['Sam', 'Lee'],
];

const E164 = /^\+[1-9]\d{1,14}$/;

/** Trim, keep within the 2–50 character rule, and fall back if the result is too short. */
function fitName(value: string, fallback: string): string {
  const v = value.trim().slice(0, 50).trim();
  return v.length >= 2 ? v : fallback;
}

/** Make the email ASCII and unique within one run, whatever faker returns. */
function uniqueEmail(raw: string, i: number): string {
  const [local = 'contact', domain = 'example.com'] = raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split('@');
  const safeLocal = local.replace(/[^a-z0-9._-]/g, '').replace(/^\.+|\.+$/g, '') || 'contact';
  return `${safeLocal}.${i}@${domain}`;
}

export function generateContacts({
  count,
  seed,
  refDate = new Date(),
}: GenerateOptions): ContactDoc[] {
  // A Faker locale list is a fallback chain, not a mix, so build one instance per locale
  // and pick one per contact. Accented names (José, Müller, Françoise) then exercise
  // accent-insensitive search. Each instance gets its own derived seed, so output stays deterministic.
  const faker = new Faker({ locale: [en, base] });
  faker.seed(seed);
  const localized = [en, de, es, fr].map((locale, k) => {
    const f = new Faker({ locale: [locale, en, base] });
    f.seed(seed * 31 + k);
    return f;
  });

  const docs: ContactDoc[] = [];
  for (let i = 0; i < count; i++) {
    const planted = PLANTED_NAMES[i];
    const people = faker.helpers.arrayElement(localized).person;
    const firstName = fitName(planted?.[0] ?? people.firstName(), 'Alex');
    const lastName = fitName(planted?.[1] ?? people.lastName(), 'Smith');

    const phone = faker.datatype.boolean(0.7)
      ? faker.phone.number({ style: 'international' })
      : undefined;
    const input: ContactInput = {
      firstName,
      lastName,
      email: uniqueEmail(faker.internet.email({ firstName, lastName }), i),
      phone: phone && E164.test(phone) ? phone : undefined,
      // About a quarter of contacts get no tags, which exercises the UI's empty state.
      tags: faker.helpers.arrayElements(
        SEED_TAGS,
        faker.helpers.weightedArrayElement([
          { weight: 25, value: 0 },
          { weight: 40, value: 1 },
          { weight: 25, value: 2 },
          { weight: 10, value: 3 },
        ]),
      ),
    };

    // Timestamps spread over the past year make `sort=createdAt` and `sort=updatedAt` meaningful.
    // About 60% of contacts have been "edited" since creation, and their version reflects that.
    const createdAt = faker.date.past({ years: 1, refDate });
    const edited = faker.datatype.boolean(0.6);
    const updatedAt = edited ? faker.date.between({ from: createdAt, to: refDate }) : createdAt;
    const version = edited ? faker.number.int({ min: 2, max: 6 }) : 1;

    docs.push(buildContactDoc(input, { id: faker.string.uuid(), createdAt, updatedAt, version }));
  }
  return docs;
}

export interface SeedOptions extends GenerateOptions {
  /** Delete every existing contact first. */
  reset: boolean;
  batchSize?: number;
}

export interface SeedResult {
  deleted: number;
  inserted: number;
  /** Rows the unique email index rejected, e.g. re-running the same seed without `reset`. */
  skippedDuplicates: number;
}

export async function seedContacts(db: Db, opts: SeedOptions): Promise<SeedResult> {
  const col = db.collection<ContactDoc>(CONTACTS_COLLECTION);
  const deleted = opts.reset ? (await col.deleteMany({})).deletedCount : 0;
  const docs = generateContacts(opts);
  const batchSize = opts.batchSize ?? 1000;

  let inserted = 0;
  let skippedDuplicates = 0;
  for (let i = 0; i < docs.length; i += batchSize) {
    const batch = docs.slice(i, i + batchSize);
    try {
      // `ordered: false` keeps inserting the rest of the batch after a duplicate-key error.
      inserted += (await col.insertMany(batch, { ordered: false })).insertedCount;
    } catch (err) {
      const dupOnly =
        err instanceof MongoBulkWriteError &&
        (Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors]).every(
          (e) => e.code === 11000,
        );
      if (!dupOnly) throw err;
      inserted += err.result.insertedCount;
      skippedDuplicates += batch.length - err.result.insertedCount;
    }
  }
  return { deleted, inserted, skippedDuplicates };
}
