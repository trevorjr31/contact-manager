import { MongoClient, type Db } from 'mongodb';

export interface Mongo {
  client: MongoClient;
  db: Db;
}

/**
 * Connects and pings so a bad URL or unreachable server fails at startup, not
 * on the first request. The database name is passed explicitly (see config.mongoDbName),
 * so it doesn't matter whether the URL has one.
 */
export async function connectMongo(url: string, dbName: string): Promise<Mongo> {
  const client = new MongoClient(url, {
    serverSelectionTimeoutMS: 5_000,
    // Retries are on by default in the driver. Listed here because the repository
    // depends on single-document writes being retried safely after a network blip.
    retryWrites: true,
    retryReads: true,
  });
  await client.connect();
  const db = client.db(dbName);
  await db.command({ ping: 1 });
  return { client, db };
}
