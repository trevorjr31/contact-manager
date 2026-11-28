import type { Db } from 'mongodb';
import type { Migration } from './types.js';

/**
 * Server-side `$jsonSchema` validator. It is a second line of defence behind
 * API validation: it catches a bug or a manual write that would otherwise
 * store a malformed document. It checks types and required fields only.
 * Business rules (lengths, formats) belong to the API so they can be changed
 * without a migration.
 */
const contactsValidator = {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      '_id',
      'firstName',
      'lastName',
      'email',
      'tags',
      'version',
      'createdAt',
      'updatedAt',
      'firstNameKey',
      'lastNameKey',
      'emailKey',
    ],
    properties: {
      _id: { bsonType: 'string' },
      firstName: { bsonType: 'string' },
      lastName: { bsonType: 'string' },
      email: { bsonType: 'string' },
      phone: { bsonType: 'string' },
      tags: { bsonType: 'array', items: { bsonType: 'string' } },
      version: { bsonType: ['int', 'long'], minimum: 1 },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
      firstNameKey: { bsonType: 'string' },
      lastNameKey: { bsonType: 'string' },
      emailKey: { bsonType: 'string' },
    },
  },
};

async function collectionExists(db: Db, name: string): Promise<boolean> {
  return (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0;
}

export const contactsCollection: Migration = {
  id: '001-contacts-collection',
  description: 'Create contacts collection with schema validator and indexes',
  async up(db) {
    if (await collectionExists(db, 'contacts')) {
      await db.command({ collMod: 'contacts', validator: contactsValidator });
    } else {
      await db.createCollection('contacts', {
        validator: contactsValidator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
    }

    // Every list query sorts on one of these indexes, with `_id` as a final tie-breaker
    // so pages are stable (no repeated or skipped rows). The same indexes serve the
    // anchored, case-folded prefix search on `q`. See README "Data model & indexing".
    await db.collection('contacts').createIndexes([
      // Uniqueness is enforced here, which makes it race-proof: two concurrent
      // creates with the same email can't both succeed. Also serves email
      // prefix search and sort=email (it's unique, so no tie-breaker needed).
      { key: { emailKey: 1 }, name: 'uniq_emailKey', unique: true },
      // sort=lastName (then firstName); also lastName prefix search.
      { key: { lastNameKey: 1, firstNameKey: 1, _id: 1 }, name: 'lastName_firstName_id' },
      // sort=firstName (then lastName); also firstName prefix search.
      { key: { firstNameKey: 1, lastNameKey: 1, _id: 1 }, name: 'firstName_lastName_id' },
      { key: { createdAt: 1, _id: 1 }, name: 'createdAt_id' },
      { key: { updatedAt: 1, _id: 1 }, name: 'updatedAt_id' },
    ]);
  },
};
