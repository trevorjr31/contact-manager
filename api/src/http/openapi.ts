import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { API_PREFIX, SESSION_COOKIE } from '@contacts/shared';
import type { Config } from '../config.js';

export const OPENAPI_INFO = {
  title: 'Contacts API',
  version: '1.0.0',
  description: [
    'REST API for the Contacts Manager.',
    '',
    '- **Auth:** `POST /api/auth/login` sets an httpOnly `session` cookie that the browser sends on every later call.',
    '- **Errors:** every non-2xx body is `{ code, message, details?, correlationId }`.',
    '- **Concurrency:** contact responses carry `ETag: "<version>"`. `PUT` requires `If-Match` (428 if missing, 412 if stale).',
  ].join('\n'),
};

/**
 * The OpenAPI 3.1 document is generated from the same TypeBox route schemas Fastify validates
 * with, so the contract can't drift from the code. A copy is committed (`api/openapi.json`, from
 * `npm run openapi`), and a test fails if it's out of date. That way contract changes show up
 * in code review.
 */
export const openapiPlugin = fp<{ config: Config }>(
  async (app, { config }) => {
    await app.register(swagger, {
      openapi: {
        openapi: '3.1.0',
        info: OPENAPI_INFO,
        tags: [
          { name: 'auth', description: 'Sign in and out' },
          { name: 'contacts', description: 'Contact management (requires a session)' },
          { name: 'health', description: 'Liveness and readiness probes' },
        ],
        components: {
          securitySchemes: {
            cookieAuth: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
          },
        },
      },
    });

    if (!config.apiDocsEnabled) return;

    // Interactive docs. The UI is same-origin with the API, so signing in through
    // "POST /api/auth/login" in the UI sets the cookie, and "Try it out" then works on contacts.
    await app.register(swaggerUi, {
      routePrefix: `${API_PREFIX}/docs`,
      uiConfig: { docExpansion: 'list', deepLinking: true, persistAuthorization: false },
      staticCSP: true,
    });
    app.get(`${API_PREFIX}/openapi.json`, { schema: { hide: true } }, async () => app.swagger());
  },
  { name: 'openapi' },
);
