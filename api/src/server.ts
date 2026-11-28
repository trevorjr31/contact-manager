import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { pendingMigrations } from './db/migrations/index.js';

const config = loadConfig();
const app = await buildApp(config);

// Refuse to serve against a schema this code doesn't expect. Migrations are a
// separate release step (`npm run db:migrate`); see src/migrate.ts.
const pending = await pendingMigrations(app.mongo.db);
if (pending.length > 0) {
  app.log.fatal({ pending }, 'database has pending migrations; run `npm run db:migrate`');
  await app.close();
  process.exit(1);
}

// Graceful shutdown: stop taking new connections and let in-flight requests finish.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, 'error during shutdown');
        process.exit(1);
      },
    );
  });
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.fatal({ err }, 'failed to start');
  process.exit(1);
}
