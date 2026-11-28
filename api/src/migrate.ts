/**
 * CLI: `npm run db:migrate`. In production this runs as its own release step
 * (a one-off job before new app instances start), not inside every server
 * start-up. That keeps start-up fast and makes a failed migration block the
 * deploy instead of crash-looping the app.
 */
import './load-env.js';
import pino from 'pino';
import { loadConfig } from './config.js';
import { connectMongo } from './db/mongo.js';
import { runMigrations } from './db/migrations/index.js';
import { loggerOptions } from './http/logging.js';

const config = loadConfig();
const log = pino(loggerOptions(config));
const { client, db } = await connectMongo(config.mongoUrl, config.mongoDbName);

try {
  const applied = await runMigrations(db, log);
  log.info(
    { db: db.databaseName, applied },
    applied.length ? 'migrations applied' : 'database up to date',
  );
} catch (err) {
  log.fatal({ err }, 'migration failed');
  process.exitCode = 1;
} finally {
  await client.close();
}
