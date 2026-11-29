/**
 * Dev and demo data: `npm run db:seed -- [--count 200] [--seed 42] [--reset]`
 * Refuses to run in production and against a database with pending migrations.
 */
import '../src/load-env.js';
import { parseArgs } from 'node:util';
import pino from 'pino';
import { loadConfig } from '../src/config.js';
import { connectMongo } from '../src/db/mongo.js';
import { pendingMigrations } from '../src/db/migrations/index.js';
import { seedContacts, seedDemoUser } from './seed-data.js';

const { values } = parseArgs({
  options: {
    count: { type: 'string', default: '200' },
    seed: { type: 'string', default: '42' },
    reset: { type: 'boolean', default: false },
    // Contacts only, no demo login. Use against any shared or production database: the demo
    // password is published in api/.env.example.
    'skip-demo-user': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log('Usage: npm run db:seed -- [--count 200] [--seed 42] [--reset] [--skip-demo-user]');
  process.exit(0);
}

const count = Number(values.count);
const seed = Number(values.seed);
if (!Number.isInteger(count) || count < 1 || count > 1_000_000) {
  console.error(`--count must be an integer from 1 to 1000000 (got "${values.count}")`);
  process.exit(1);
}
if (!Number.isInteger(seed)) {
  console.error(`--seed must be an integer (got "${values.seed}")`);
  process.exit(1);
}

const config = loadConfig();
const log = pino({ level: config.logLevel });

if (config.nodeEnv === 'production') {
  log.fatal('refusing to seed: NODE_ENV=production');
  process.exit(1);
}

const { client, db } = await connectMongo(config.mongoUrl, config.mongoDbName);
try {
  const pending = await pendingMigrations(db);
  if (pending.length > 0) {
    log.fatal({ pending }, 'database has pending migrations; run `npm run db:migrate` first');
    process.exitCode = 1;
  } else {
    const started = Date.now();
    const result = await seedContacts(db, { count, seed, reset: values.reset });
    if (values['skip-demo-user']) {
      log.info('demo user skipped (--skip-demo-user)');
    } else {
      const user = await seedDemoUser(db);
      log.info(
        { email: user.email },
        'demo user ready (password: see README / SEED_USER_PASSWORD)',
      );
    }
    log.info(
      { db: db.databaseName, count, seed, ...result, ms: Date.now() - started },
      'seed complete',
    );
  }
} catch (err) {
  log.fatal({ err }, 'seed failed');
  process.exitCode = 1;
} finally {
  await client.close();
}
