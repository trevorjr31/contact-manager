import Fastify, { type FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { API_PREFIX, CORRELATION_HEADER } from '@contacts/shared';
import type { Config } from './config.js';
import { dbPlugin } from './db/plugin.js';
import type { Mongo } from './db/mongo.js';
import { genReqId } from './http/correlation.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { validatorCompiler } from './http/validation.js';
import { contactsRoutes } from './contacts/contacts.routes.js';
import rateLimit from '@fastify/rate-limit';
import { authPlugin } from './auth/auth.plugin.js';
import { authRoutes } from './auth/auth.routes.js';
import { healthRoutes } from './health/health.routes.js';
import { openapiPlugin } from './http/openapi.js';
import { AccessLogController, LOG_REDACT_PATHS } from './http/logging.js';
import { securityPlugin } from './http/security.js';
import { staticPlugin, wantsSpaShell } from './http/static.js';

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
      redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
      ...(config.nodeEnv === 'development' && {
        transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } },
      }),
    },
    genReqId,
    requestIdHeader: false, // genReqId reads and validates the header itself
    logController: new AccessLogController(),
    bodyLimit: BODY_LIMIT_BYTES,
    // A hop count becomes a trust function: trust the N closest proxies.
    trustProxy:
      typeof config.trustProxy === 'number'
        ? (_addr: string, hop: number) => hop < (config.trustProxy as number)
        : config.trustProxy,
    // Drop requests that take longer than this to arrive in full (slow-loris protection).
    requestTimeout: 30_000,
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler((req, reply) => {
    // With the UI served from here, a client-side route (`/contacts/123`) gets the SPA shell.
    if (config.staticDir && wantsSpaShell(req.method, req.url, req.headers.accept)) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    }
    return notFoundHandler(req, reply);
  });
  // The API speaks only JSON. Without this, Fastify's built-in text/plain parser would let a
  // plain-text body through to validation (422) instead of a clear 415.
  app.removeContentTypeParser('text/plain');

  app.addHook('onRequest', async (req, reply) => {
    reply.header(CORRELATION_HEADER, req.id);
    // API responses hold personal data, so browsers and proxies must never store them.
    // (Static UI files set their own caching; see http/static.ts.)
    if (req.url.startsWith(API_PREFIX)) reply.header('cache-control', 'no-store');
  });

  await app.register(securityPlugin, { config });

  await app.register(dbPlugin, deps.mongo ? { mongo: deps.mongo } : { url: config.mongoUrl });

  // Registered before any route, so it sees every route's schema.
  await app.register(openapiPlugin, { config });
  // Off globally; individual routes opt in (currently only login).
  await app.register(rateLimit, { global: false });
  await app.register(authPlugin, { config });
  await app.register(healthRoutes, { prefix: API_PREFIX });
  await app.register(authRoutes, { prefix: API_PREFIX, config });
  await app.register(contactsRoutes, { prefix: API_PREFIX });

  if (config.staticDir) await app.register(staticPlugin, { root: config.staticDir });

  return app;
}
