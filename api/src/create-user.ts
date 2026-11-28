/**
 * CLI: create a login, or reset an existing user's password and name.
 *
 *   npm run user:create -- --email you@example.com --name "Your Name"
 *
 * The password is typed at a hidden prompt (or piped on stdin), never passed as an argument, so it
 * stays out of shell history and process listings. Only its scrypt hash is stored. Point
 * MONGO_URL / MONGO_DB_NAME at the target database: for production, through the SSH tunnel
 * (README "Connecting with MongoDB Compass").
 *
 * This is how production gets its accounts: there's no sign-up, and the seed script (with its demo
 * login) refuses to run in production.
 */
import './load-env.js';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { loadConfig } from './config.js';
import { connectMongo } from './db/mongo.js';
import { pendingMigrations } from './db/migrations/index.js';
import { UsersRepository } from './auth/users.repository.js';

export const MIN_PASSWORD_LENGTH = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reads one line without echoing it when stdin is a terminal; reads plainly when piped. */
async function readPassword(prompt: string): Promise<string> {
  const muted = new Writable({ write: (_chunk, _enc, cb) => cb() });
  const rl = createInterface({
    input: process.stdin,
    output: process.stdin.isTTY ? muted : undefined,
    terminal: process.stdin.isTTY,
  });
  if (process.stdin.isTTY) process.stdout.write(prompt);
  const line = await new Promise<string>((resolve) => rl.once('line', resolve));
  rl.close();
  if (process.stdin.isTTY) process.stdout.write('\n');
  return line;
}

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || !values.email || !values.name) {
  console.log('Usage: npm run user:create -- --email you@example.com --name "Your Name"');
  process.exit(values.help ? 0 : 1);
}
if (!EMAIL.test(values.email)) {
  console.error('--email must be a valid email address');
  process.exit(1);
}
if (values.name.trim().length < 2) {
  console.error('--name must be at least 2 characters');
  process.exit(1);
}

const password = await readPassword(
  `Password for ${values.email} (min ${MIN_PASSWORD_LENGTH} characters): `,
);
if (password.length < MIN_PASSWORD_LENGTH) {
  console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  process.exit(1);
}
if (process.stdin.isTTY && (await readPassword('Repeat password: ')) !== password) {
  console.error('Passwords do not match');
  process.exit(1);
}

const config = loadConfig();
const { client, db } = await connectMongo(config.mongoUrl, config.mongoDbName);
try {
  const pending = await pendingMigrations(db);
  if (pending.length > 0) {
    console.error(
      `Database "${db.databaseName}" has pending migrations (${pending.join(', ')}). Deploy (or npm run db:migrate) first.`,
    );
    process.exitCode = 1;
  } else {
    const user = await new UsersRepository(db).upsert({
      email: values.email,
      name: values.name,
      password,
    });
    console.log(`User ready: ${user.email} (${user.name}) in database "${db.databaseName}"`);
  }
} finally {
  await client.close();
}
