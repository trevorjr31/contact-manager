import { MongoClient, type Db } from 'mongodb';

export interface Mongo {
  client: MongoClient;
  db: Db;
}

/**
 * Connects and pings so a bad URL or unreachable server fails at startup, not
 * on the first request. The database name comes from the URL path
 * (e.g. `mongodb://host:27017/contacts`).
 */
export async function connectMongo(url: string): Promise<Mongo> {
  const client = new MongoClient(url, {
    serverSelectionTimeoutMS: 5_000,
    // Retries are on by default in the driver. Listed here because the repository
    // depends on single-document writes being retried safely after a network blip.
    retryWrites: true,
    retryReads: true,
  });
  await client.connect();
  const db = client.db();
  await db.command({ ping: 1 });
  return { client, db };
}
