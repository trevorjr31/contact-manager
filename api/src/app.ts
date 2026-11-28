import Fastify, { type FastifyInstance } from 'fastify';
import { API_PREFIX } from '@contacts/shared';
import type { Config } from './config.js';
import { dbPlugin } from './db/plugin.js';
import type { Mongo } from './db/mongo.js';

export interface AppDeps {
  /** An existing Mongo connection. If omitted, the app connects with `config.mongoUrl`. */
  mongo?: Mongo;
}

/**
 * Builds the Fastify app without starting it, so tests can drive it with
 * `app.inject()` and no network port.
 */
export async function buildApp(config: Config, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      ...(config.nodeEnv === 'development' && {
        transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } },
      }),
    },
  });

  await app.register(dbPlugin, deps.mongo ? { mongo: deps.mongo } : { url: config.mongoUrl });

  // Liveness probe. A readiness check that also pings MongoDB comes in step 5.
  app.get(`${API_PREFIX}/health`, async () => ({ status: 'ok' }));

  return app;
}
