import './load-env.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { pendingMigrations } from './db/migrations/index.js';

/** If in-flight requests haven't finished by then, exit anyway (orchestrators send SIGKILL soon after). */
const SHUTDOWN_TIMEOUT_MS = 10_000;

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

let shuttingDown = false;
/**
 * Graceful shutdown:
 *  1. app.close() stops accepting connections. New requests get 503, so readiness probes fail
 *     and the load balancer moves traffic elsewhere.
 *  2. In-flight requests finish, then the MongoDB pool closes (onClose hook).
 *  3. A timer forces exit if that hangs.
 */
function shutdown(reason: string, exitCode: number): void {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ reason }, 'shutting down');
  setTimeout(() => {
    app.log.error({ timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  app.close().then(
    () => process.exit(exitCode),
    (err: unknown) => {
      app.log.error({ err }, 'error during shutdown');
      process.exit(1);
    },
  );
}

process.once('SIGTERM', () => shutdown('SIGTERM', 0));
process.once('SIGINT', () => shutdown('SIGINT', 0));
// After an unexpected error the process state is unknown. Log it, drain, and let the
// orchestrator start a fresh instance instead of carrying on half-broken.
process.on('uncaughtException', (err) => {
  app.log.fatal({ err }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (err) => {
  app.log.fatal({ err }, 'unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.fatal({ err }, 'failed to start');
  process.exit(1);
}
