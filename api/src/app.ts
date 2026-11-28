import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { API_PREFIX, CORRELATION_HEADER } from '@contacts/shared';
import type { Config } from './config.js';
import { dbPlugin } from './db/plugin.js';
import type { Mongo } from './db/mongo.js';
import { genReqId } from './http/correlation.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { validatorCompiler } from './http/validation.js';
import { contactsRoutes } from './contacts/contacts.routes.js';

export interface AppDeps {
  /** An existing Mongo connection. If omitted, the app connects with `config.mongoUrl`. */
  mongo?: Mongo;
}

/** A contact is under 2 KB. Anything far bigger is a mistake or abuse. */
const BODY_LIMIT_BYTES = 16 * 1024;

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
    genReqId,
    requestIdHeader: false, // genReqId reads and validates the header itself
    logController: new LogController({ requestIdLogLabel: 'correlationId' }),
    bodyLimit: BODY_LIMIT_BYTES,
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);
  // The API speaks only JSON. Without this, Fastify's built-in text/plain parser would let a
  // plain-text body through to validation (422) instead of a clear 415.
  app.removeContentTypeParser('text/plain');

  app.addHook('onRequest', async (req, reply) => {
    reply.header(CORRELATION_HEADER, req.id);
    // Contacts are personal data: tell browsers and proxies never to store responses.
    reply.header('cache-control', 'no-store');
  });

  await app.register(dbPlugin, deps.mongo ? { mongo: deps.mongo } : { url: config.mongoUrl });

  // Liveness probe. A readiness check that also pings MongoDB comes in step 5.
  app.get(`${API_PREFIX}/health`, async () => ({ status: 'ok' }));

  await app.register(contactsRoutes, { prefix: API_PREFIX });

  return app;
}
