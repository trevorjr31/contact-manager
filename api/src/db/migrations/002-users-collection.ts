import type { Migration } from './types.js';

const usersValidator = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['_id', 'email', 'emailKey', 'name', 'passwordHash', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'string' },
      email: { bsonType: 'string' },
      emailKey: { bsonType: 'string' },
      name: { bsonType: 'string' },
      passwordHash: { bsonType: 'string', pattern: '^scrypt\\$' },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
};

export const usersCollection: Migration = {
  id: '002-users-collection',
  description: 'Create users collection with schema validator and unique email index',
  async up(db) {
    const exists =
      (await db.listCollections({ name: 'users' }, { nameOnly: true }).toArray()).length > 0;
    if (exists) {
      await db.command({ collMod: 'users', validator: usersValidator });
    } else {
      await db.createCollection('users', {
        validator: usersValidator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
    }
    // Login looks users up by normalized email, and the index also enforces one account per address.
    await db
      .collection('users')
      .createIndex({ emailKey: 1 }, { name: 'uniq_emailKey', unique: true });
  },
};
