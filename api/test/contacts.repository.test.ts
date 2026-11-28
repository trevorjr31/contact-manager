import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ContactsRepository,
  CONTACTS_COLLECTION,
  buildSearchFilter,
  buildSort,
} from '../src/contacts/contacts.repository.js';
import {
  ContactNotFoundError,
  DuplicateEmailError,
  VersionConflictError,
} from '../src/contacts/errors.js';
import type { ContactDoc, ContactInput } from '../src/contacts/contact.model.js';
import { createTestDb } from './helpers/db.js';

const input = (overrides: Partial<ContactInput> = {}): ContactInput => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  ...overrides,
});

describe('ContactsRepository', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let repo: ContactsRepository;

  beforeAll(async () => {
    testDb = await createTestDb();
    repo = new ContactsRepository(testDb.db);
  });
  afterAll(async () => {
    await testDb.drop();
  });
  beforeEach(async () => {
    await testDb.db.collection(CONTACTS_COLLECTION).deleteMany({});
  });

  describe('create', () => {
    it('assigns id, version 1 and equal UTC timestamps; normalizes input', async () => {
      const before = Date.now();
      const c = await repo.create(
        input({ firstName: '  Ada ', phone: ' +15551234567 ', tags: [' vip ', 'vip', '', 'math'] }),
      );
      expect(c.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(c.version).toBe(1);
      expect(c.firstName).toBe('Ada');
      expect(c.phone).toBe('+15551234567');
      expect(c.tags).toEqual(['vip', 'math']);
      expect(c.createdAt.getTime()).toBe(c.updatedAt.getTime());
      expect(c.createdAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(await repo.findById(c.id)).toEqual(c);
    });

    it('omits phone when blank', async () => {
      const c = await repo.create(input({ phone: '   ' }));
      expect(c).not.toHaveProperty('phone');
    });

    it('rejects a duplicate email case- and whitespace-insensitively', async () => {
      await repo.create(input());
      await expect(repo.create(input({ email: '  ADA@Example.com ' }))).rejects.toBeInstanceOf(
        DuplicateEmailError,
      );
    });

    it('lets exactly one of many concurrent same-email creates win (DB-enforced)', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, (_, i) => repo.create(input({ firstName: `Ada${i}` }))),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      const dup = results.filter(
        (r) => r.status === 'rejected' && r.reason instanceof DuplicateEmailError,
      );
      expect(ok).toHaveLength(1);
      expect(dup).toHaveLength(9);
    });
  });

  describe('findById', () => {
    it('returns null for unknown id', async () => {
      expect(await repo.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
    });
  });

  describe('update', () => {
    it('replaces fields, bumps version and updatedAt, keeps createdAt', async () => {
      const c = await repo.create(input({ phone: '+15550000000', tags: ['a'] }));
      await new Promise((r) => setTimeout(r, 5));
      const u = await repo.update(c.id, 1, input({ lastName: 'Byron', tags: ['b'] }));
      expect(u.version).toBe(2);
      expect(u.lastName).toBe('Byron');
      expect(u.tags).toEqual(['b']);
      expect(u).not.toHaveProperty('phone'); // full replacement: omitted phone is cleared
      expect(u.createdAt).toEqual(c.createdAt);
      expect(u.updatedAt.getTime()).toBeGreaterThan(c.updatedAt.getTime());
    });

    it('rejects a stale version with the current version', async () => {
      const c = await repo.create(input());
      await repo.update(c.id, 1, input({ lastName: 'One' }));
      const err = await repo.update(c.id, 1, input({ lastName: 'Two' })).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(VersionConflictError);
      expect(err).toMatchObject({ expectedVersion: 1, currentVersion: 2 });
      expect((await repo.findById(c.id))?.lastName).toBe('One');
    });

    it('lets exactly one of two concurrent updates on the same version win', async () => {
      const c = await repo.create(input());
      const results = await Promise.allSettled([
        repo.update(c.id, 1, input({ lastName: 'Left' })),
        repo.update(c.id, 1, input({ lastName: 'Right' })),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect((await repo.findById(c.id))?.version).toBe(2);
    });

    it('throws NotFound for unknown id', async () => {
      await expect(
        repo.update('00000000-0000-4000-8000-000000000000', 1, input()),
      ).rejects.toBeInstanceOf(ContactNotFoundError);
    });

    it('rejects changing email to one already taken', async () => {
      await repo.create(input());
      const other = await repo.create(input({ email: 'grace@example.com' }));
      await expect(
        repo.update(other.id, 1, input({ email: 'ADA@example.com' })),
      ).rejects.toBeInstanceOf(DuplicateEmailError);
    });
  });

  describe('delete', () => {
    it('deletes, then reports NotFound', async () => {
      const c = await repo.create(input());
      await repo.delete(c.id);
      expect(await repo.findById(c.id)).toBeNull();
      await expect(repo.delete(c.id)).rejects.toBeInstanceOf(ContactNotFoundError);
    });

    it('honours expectedVersion', async () => {
      const c = await repo.create(input());
      await repo.update(c.id, 1, input({ lastName: 'Changed' }));
      await expect(repo.delete(c.id, 1)).rejects.toBeInstanceOf(VersionConflictError);
      await repo.delete(c.id, 2);
      expect(await repo.findById(c.id)).toBeNull();
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      for (const [firstName, lastName, email] of [
        ['Ada', 'Lovelace', 'ada@example.com'],
        ['Grace', 'Hopper', 'grace@navy.mil'],
        ['José', 'García', 'jose@example.es'],
        ['Alan', 'Turing', 'alan@bletchley.uk'],
        ['Zed', 'Smith', 'zed@smith.io'],
        ['Anna', 'Smith', 'anna@smith.io'],
        ['Anna', 'Smith', 'anna2@smith.io'], // exact name tie: _id decides
      ] as const) {
        await repo.create({ firstName, lastName, email });
      }
    });

    const base = { sort: 'lastName', order: 'asc', page: 1, pageSize: 50 } as const;

    it('sorts by lastName, firstName, then id; desc is the exact reverse', async () => {
      const asc = await repo.list(base);
      expect(asc.total).toBe(7);
      expect(asc.items.map((c) => c.lastName)).toEqual([
        'García',
        'Hopper',
        'Lovelace',
        'Smith',
        'Smith',
        'Smith',
        'Turing',
      ]);
      const smiths = asc.items.filter((c) => c.lastName === 'Smith');
      expect(smiths.map((c) => c.firstName)).toEqual(['Anna', 'Anna', 'Zed']);
      expect(smiths[0]!.id < smiths[1]!.id).toBe(true);

      const desc = await repo.list({ ...base, order: 'desc' });
      expect(desc.items.map((c) => c.id)).toEqual(asc.items.map((c) => c.id).reverse());
    });

    it('paginates without overlap or gaps', async () => {
      const all = (await repo.list(base)).items.map((c) => c.id);
      const pages: string[] = [];
      for (let page = 1; page <= 3; page++) {
        const r = await repo.list({ ...base, page, pageSize: 3 });
        expect(r.total).toBe(7);
        pages.push(...r.items.map((c) => c.id));
      }
      expect(pages).toEqual(all);
    });

    it('returns an empty page past the end', async () => {
      const r = await repo.list({ ...base, page: 10, pageSize: 3 });
      expect(r).toEqual({ items: [], total: 7 });
    });

    it.each([
      ['smith', 3],
      ['SMI', 3],
      ['anna smith', 2],
      ['smith an', 2],
      ['jose', 1], // accent-insensitive
      ['garc', 1],
      ['grace@navy', 1],
      ['navy', 0], // prefix match only, not substring
      ['.*', 0], // regex metacharacters are literal
      ['   ', 7],
    ])('search q=%j finds %i', async (q, n) => {
      expect((await repo.list({ ...base, q })).total).toBe(n);
    });

    it.each(['lastName', 'firstName', 'email', 'createdAt', 'updatedAt'] as const)(
      'sort=%s is served by an index with no in-memory sort',
      async (sort) => {
        for (const order of ['asc', 'desc'] as const) {
          const plan = await testDb.db
            .collection(CONTACTS_COLLECTION)
            .find({})
            .sort(buildSort(sort, order))
            .limit(10)
            .explain('queryPlanner');
          const stages = JSON.stringify(plan.queryPlanner.winningPlan);
          expect(stages).toContain('IXSCAN');
          expect(stages).not.toContain('"stage":"SORT"');
          expect(stages).not.toContain('COLLSCAN');
        }
      },
    );

    it('search uses index scans, not a collection scan', async () => {
      const plan = await testDb.db
        .collection<ContactDoc>(CONTACTS_COLLECTION)
        .find(buildSearchFilter('smi'))
        .explain('queryPlanner');
      const stages = JSON.stringify(plan.queryPlanner.winningPlan);
      expect(stages).toContain('IXSCAN');
      expect(stages).not.toContain('COLLSCAN');
    });
  });
});
