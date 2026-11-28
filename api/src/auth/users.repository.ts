import { randomUUID } from 'node:crypto';
import type { Collection, Db } from 'mongodb';
import { searchKey } from '../contacts/contact.model.js';
import { hashPassword } from './password.js';

export const USERS_COLLECTION = 'users';

export interface UserDoc {
  _id: string;
  email: string;
  /** Same normalization as contact emails: case- and accent-folded. Unique. */
  emailKey: string;
  name: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface User {
  id: string;
  email: string;
  name: string;
}

export function toUser(doc: UserDoc): User {
  return { id: doc._id, email: doc.email, name: doc.name };
}

export class UsersRepository {
  private readonly col: Collection<UserDoc>;

  constructor(db: Db) {
    this.col = db.collection<UserDoc>(USERS_COLLECTION);
  }

  /** Includes the password hash. Use only to check credentials. */
  findByEmailForLogin(email: string): Promise<UserDoc | null> {
    return this.col.findOne({ emailKey: searchKey(email) });
  }

  async findById(id: string): Promise<User | null> {
    const doc = await this.col.findOne({ _id: id }, { projection: { passwordHash: 0 } });
    return doc ? toUser(doc as UserDoc) : null;
  }

  /**
   * Creates the user, or resets their name and password if the email exists.
   * Used by the seed script and tests. Accounts are provisioned, not self-registered.
   */
  async upsert(input: { email: string; name: string; password: string }): Promise<User> {
    const now = new Date();
    const email = input.email.trim();
    const doc = await this.col.findOneAndUpdate(
      { emailKey: searchKey(email) },
      {
        $set: {
          email,
          name: input.name.trim(),
          passwordHash: await hashPassword(input.password),
          updatedAt: now,
        },
        $setOnInsert: { _id: randomUUID(), emailKey: searchKey(email), createdAt: now },
      },
      { upsert: true, returnDocument: 'after', projection: { passwordHash: 0 } },
    );
    return toUser(doc as UserDoc);
  }
}
