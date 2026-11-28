import { randomUUID } from 'node:crypto';
import { MongoServerError, type Collection, type Db, type Filter, type Sort } from 'mongodb';
import type { ContactSortField, SortOrder } from '@contacts/shared';
import {
  buildContactDoc,
  toContact,
  writableFields,
  searchKey,
  type Contact,
  type ContactDoc,
  type ContactInput,
} from './contact.model.js';
import { ContactNotFoundError, DuplicateEmailError, VersionConflictError } from './errors.js';

export const CONTACTS_COLLECTION = 'contacts';

export interface ListContactsQuery {
  q?: string | undefined;
  sort: ContactSortField;
  order: SortOrder;
  /** 1-based. */
  page: number;
  pageSize: number;
}

export interface ListContactsResult {
  items: Contact[];
  total: number;
}

/** At most this many words of `q` are used, which keeps the `$and`/`$or` query small. */
const MAX_SEARCH_TOKENS = 5;

/**
 * Every sort maps to an index from migration 001, and ends with a unique key
 * (`_id`, or `emailKey` which is unique itself). The order is therefore total,
 * and offset pagination never repeats or skips a row between pages unless the
 * data changes.
 */
const SORT_KEYS: Record<ContactSortField, readonly (keyof ContactDoc)[]> = {
  lastName: ['lastNameKey', 'firstNameKey', '_id'],
  firstName: ['firstNameKey', 'lastNameKey', '_id'],
  email: ['emailKey'],
  createdAt: ['createdAt', '_id'],
  updatedAt: ['updatedAt', '_id'],
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Each word of `q` must be a prefix of the first name, last name or email.
 * So "jo sm" finds "John Smith". The patterns are anchored (`^`), case-sensitive
 * and run against the pre-folded `*Key` fields, so MongoDB answers each branch
 * with an index range scan instead of a collection scan.
 */
export function buildSearchFilter(q: string | undefined): Filter<ContactDoc> {
  const tokens = searchKey(q ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TOKENS);
  if (tokens.length === 0) return {};
  const clauses = tokens.map((t) => {
    const re = new RegExp(`^${escapeRegex(t)}`);
    return { $or: [{ firstNameKey: re }, { lastNameKey: re }, { emailKey: re }] };
  });
  return clauses.length === 1 ? clauses[0]! : { $and: clauses };
}

export function buildSort(field: ContactSortField, order: SortOrder): Sort {
  const dir = order === 'asc' ? 1 : -1;
  // Every key gets the same direction, so a descending sort is the same index read in reverse.
  return Object.fromEntries(SORT_KEYS[field].map((k) => [k, dir])) as Sort;
}

function isDuplicateEmail(err: unknown): boolean {
  return (
    err instanceof MongoServerError &&
    err.code === 11000 &&
    Object.prototype.hasOwnProperty.call(err.keyPattern ?? {}, 'emailKey')
  );
}

/**
 * Every write here changes one document, and a single-document write is
 * atomic in MongoDB, so no multi-document transactions are needed. Concurrency
 * rules are enforced by the database, not by read-then-write code in the app:
 *  - email uniqueness: the unique index on `emailKey`. A losing concurrent
 *    insert or update gets E11000, which becomes DuplicateEmailError.
 *  - lost updates: update/delete match `{ _id, version }`, so a stale version
 *    matches nothing.
 */
export class ContactsRepository {
  private readonly col: Collection<ContactDoc>;

  constructor(db: Db) {
    this.col = db.collection<ContactDoc>(CONTACTS_COLLECTION);
  }

  async create(input: ContactInput): Promise<Contact> {
    const now = new Date();
    const doc = buildContactDoc(input, {
      id: randomUUID(),
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    try {
      await this.col.insertOne(doc);
    } catch (err) {
      if (isDuplicateEmail(err)) throw new DuplicateEmailError(doc.email);
      throw err;
    }
    return toContact(doc);
  }

  async findById(id: string): Promise<Contact | null> {
    const doc = await this.col.findOne({ _id: id });
    return doc ? toContact(doc) : null;
  }

  /**
   * Offset pagination, as the brief asks for (`page`, `pageSize`). Fetching the
   * page and counting run in parallel; they are two reads, not one snapshot, so
   * `total` can be off by a few if writes land in between. Keyset (cursor)
   * pagination would scale better for deep pages. See README trade-offs.
   *
   * Counting: with no search, `estimatedDocumentCount()` reads the collection's
   * metadata in O(1). `countDocuments({})` would scan every document; under load
   * testing at 100k contacts it was the most expensive query by far. With a search,
   * countDocuments is still needed, and its cost is bounded by the matching index
   * ranges.
   */
  async list(query: ListContactsQuery): Promise<ListContactsResult> {
    const filter = buildSearchFilter(query.q);
    const isUnfiltered = Object.keys(filter).length === 0;
    const [docs, total] = await Promise.all([
      this.col
        .find(filter)
        .sort(buildSort(query.sort, query.order))
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .toArray(),
      isUnfiltered ? this.col.estimatedDocumentCount() : this.col.countDocuments(filter),
    ]);
    return { items: docs.map(toContact), total };
  }

  /**
   * Full replacement of the client-writable fields, applied only if the stored
   * version still equals `expectedVersion`. On success the version goes up by
   * 1 and `updatedAt` is set to now.
   */
  async update(id: string, expectedVersion: number, input: ContactInput): Promise<Contact> {
    const { phone, ...fields } = writableFields(input);
    let doc: ContactDoc | null;
    try {
      doc = await this.col.findOneAndUpdate(
        { _id: id, version: expectedVersion },
        {
          $set: { ...fields, ...(phone !== undefined && { phone }), updatedAt: new Date() },
          ...(phone === undefined && { $unset: { phone: '' } }),
          $inc: { version: 1 },
        },
        { returnDocument: 'after' },
      );
    } catch (err) {
      if (isDuplicateEmail(err)) throw new DuplicateEmailError(fields.email);
      throw err;
    }
    if (doc) return toContact(doc);
    throw await this.whyNoMatch(id, expectedVersion);
  }

  /**
   * Deletes the contact. If `expectedVersion` is given, deletes only if the
   * stored version still matches, so a user can't delete a record that changed
   * after they last saw it.
   */
  async delete(id: string, expectedVersion?: number): Promise<void> {
    const filter: Filter<ContactDoc> =
      expectedVersion === undefined ? { _id: id } : { _id: id, version: expectedVersion };
    const { deletedCount } = await this.col.deleteOne(filter);
    if (deletedCount === 1) return;
    throw expectedVersion === undefined
      ? new ContactNotFoundError(id)
      : await this.whyNoMatch(id, expectedVersion);
  }

  /**
   * After a conditional write matches nothing: tell "gone" apart from "changed".
   * This extra read is not atomic with the write. If the document is deleted
   * in between, the caller gets NotFound, which is still a correct answer.
   */
  private async whyNoMatch(id: string, expectedVersion: number): Promise<Error> {
    const current = await this.col.findOne({ _id: id }, { projection: { version: 1 } });
    return current
      ? new VersionConflictError(id, expectedVersion, current.version)
      : new ContactNotFoundError(id);
  }
}
