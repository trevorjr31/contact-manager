import { describe, expect, it } from 'vitest';
import { dbNameFromMongoUrl, loadConfig } from '../src/config.js';

describe('MongoDB database name', () => {
  it.each([
    ['mongodb://localhost:27017/contacts', 'contacts'],
    ['mongodb://user:p%40ss@localhost:27017/contacts?authSource=admin', 'contacts'],
    [
      'mongodb+srv://user:pass@cluster0.abc.mongodb.net/prod_contacts?retryWrites=true',
      'prod_contacts',
    ],
    ['mongodb://h1:27017,h2:27017,h3:27017/contacts?replicaSet=rs0', 'contacts'],
    ['mongodb+srv://user:pass@cluster0.abc.mongodb.net/?retryWrites=true', undefined],
    ['mongodb+srv://user:pass@cluster0.abc.mongodb.net', undefined],
  ])('%s → %j', (url, expected) => {
    expect(dbNameFromMongoUrl(url)).toBe(expected);
  });

  it('prefers MONGO_DB_NAME over the URL path', () => {
    const c = loadConfig({
      NODE_ENV: 'test',
      MONGO_URL: 'mongodb://h/fromurl',
      MONGO_DB_NAME: 'explicit',
    });
    expect(c.mongoDbName).toBe('explicit');
  });

  it('accepts a URL without a database when MONGO_DB_NAME is set', () => {
    const c = loadConfig({
      NODE_ENV: 'test',
      MONGO_URL: 'mongodb+srv://u:p@cluster0.abc.mongodb.net/?retryWrites=true',
      MONGO_DB_NAME: 'contacts',
    });
    expect(c.mongoDbName).toBe('contacts');
  });

  it('refuses to start without any database name, and never echoes the URL (it holds a password)', () => {
    const url = 'mongodb+srv://admin:SuperSecret@cluster0.abc.mongodb.net/?retryWrites=true';
    expect(() => loadConfig({ NODE_ENV: 'test', MONGO_URL: url })).toThrow(/MONGO_DB_NAME/);
    try {
      loadConfig({ NODE_ENV: 'test', MONGO_URL: url });
    } catch (err) {
      expect(String(err)).not.toContain('SuperSecret');
    }
  });

  it('rejects a non-Mongo URL', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', MONGO_URL: 'postgres://x/y' })).toThrow(
      /mongodb:\/\//,
    );
  });
});
