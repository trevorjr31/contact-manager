import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

export const OPENAPI_FILE = fileURLToPath(new URL('../openapi.json', import.meta.url));

/**
 * Builds the app without touching a database (a MongoClient doesn't connect until first used,
 * and nothing here queries) and returns the OpenAPI document as stable, pretty-printed JSON.
 */
export async function generateOpenApiJson(): Promise<string> {
  const client = new MongoClient('mongodb://127.0.0.1:1/unused');
  const app = await buildApp(
    loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', API_DOCS_ENABLED: 'false' }),
    { mongo: { client, db: client.db() } },
  );
  try {
    await app.ready();
    return `${JSON.stringify(app.swagger(), null, 2)}\n`;
  } finally {
    await app.close();
    await client.close();
  }
}
