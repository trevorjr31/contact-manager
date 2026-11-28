import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateContacts, seedContacts } from '../scripts/seed-data.js';
import { ContactsRepository } from '../src/contacts/contacts.repository.js';
import { createTestDb } from './helpers/db.js';

const refDate = new Date('2026-01-01T00:00:00Z');

describe('generateContacts', () => {
  const docs = generateContacts({ count: 500, seed: 7, refDate });

  it('is deterministic for the same seed and refDate', () => {
    expect(generateContacts({ count: 500, seed: 7, refDate })).toEqual(docs);
    expect(generateContacts({ count: 500, seed: 8, refDate })).not.toEqual(docs);
  });

  it('produces data that satisfies the contact rules', () => {
    for (const d of docs) {
      expect(d.firstName.length).toBeGreaterThanOrEqual(2);
      expect(d.firstName.length).toBeLessThanOrEqual(50);
      expect(d.lastName.length).toBeGreaterThanOrEqual(2);
      expect(d.lastName.length).toBeLessThanOrEqual(50);
      expect(d.email).toMatch(/^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]+$/);
      if (d.phone !== undefined) expect(d.phone).toMatch(/^\+[1-9]\d{1,14}$/);
      expect(new Set(d.tags).size).toBe(d.tags.length);
      expect(d.updatedAt.getTime()).toBeGreaterThanOrEqual(d.createdAt.getTime());
      expect(d.createdAt.getTime()).toBeLessThanOrEqual(refDate.getTime());
      expect(d.version === 1).toBe(d.updatedAt.getTime() === d.createdAt.getTime());
    }
  });

  it('has unique emails and ids, and plants exact-name ties', () => {
    expect(new Set(docs.map((d) => d.emailKey)).size).toBe(docs.length);
    expect(new Set(docs.map((d) => d._id)).size).toBe(docs.length);
    expect(docs.filter((d) => d.firstName === 'Alex' && d.lastName === 'Morgan')).toHaveLength(3);
  });

  it('includes contacts without phone or tags and some accented names', () => {
    expect(docs.some((d) => d.phone === undefined)).toBe(true);
    expect(docs.some((d) => d.tags.length === 0)).toBe(true);
    expect(docs.some((d) => d.firstName + d.lastName !== d.firstNameKey + d.lastNameKey)).toBe(
      true,
    );
    expect(docs.some((d) => /[^\p{ASCII}]/u.test(d.firstName + d.lastName))).toBe(true);
  });
});

describe('seedContacts', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;

  beforeAll(async () => {
    testDb = await createTestDb();
  });
  afterAll(async () => {
    await testDb.drop();
  });

  it('inserts through the collection validator in batches', async () => {
    const r = await seedContacts(testDb.db, {
      count: 250,
      seed: 1,
      refDate,
      reset: true,
      batchSize: 100,
    });
    expect(r).toEqual({ deleted: 0, inserted: 250, skippedDuplicates: 0 });
  });

  it('skips duplicates when re-run without reset', async () => {
    const r = await seedContacts(testDb.db, {
      count: 250,
      seed: 1,
      refDate,
      reset: false,
      batchSize: 100,
    });
    expect(r).toEqual({ deleted: 0, inserted: 0, skippedDuplicates: 250 });
  });

  it('reset replaces the data, and the repository can read it', async () => {
    const r = await seedContacts(testDb.db, { count: 50, seed: 2, refDate, reset: true });
    expect(r).toEqual({ deleted: 250, inserted: 50, skippedDuplicates: 0 });
    const page = await new ContactsRepository(testDb.db).list({
      sort: 'lastName',
      order: 'asc',
      page: 1,
      pageSize: 10,
    });
    expect(page.total).toBe(50);
    expect(page.items).toHaveLength(10);
  });
});
