import fp from 'fastify-plugin';
import helmet from '@fastify/helmet';
import { API_PREFIX } from '@contacts/shared';
import type { Config } from '../config.js';

/**
 * Security headers on every response (helmet), with a strict Content-Security-Policy:
 *  - scripts, styles, fonts and fetches only from this origin; no inline scripts
 *  - no framing (clickjacking), no plugins, no <base> or form hijacking
 *  - HSTS only in production (it would pin plain-http localhost to https)
 *
 * The Swagger UI under /api/docs ships its own CSP for its bundled assets (`staticCSP`), so it
 * gets the other headers but not this CSP.
 */
export const securityPlugin = fp<{ config: Config }>(
  async (app, { config }) => {
    const isProd = config.nodeEnv === 'production';
    await app.register(helmet, {
      global: false,
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          ...(isProd && config.cookieSecure && { upgradeInsecureRequests: [] }),
        },
      },
      hsts: isProd ? { maxAge: 15552000, includeSubDomains: true } : false,
      // The app loads nothing cross-origin, so COEP would only add risk of breaking things.
      crossOriginEmbedderPolicy: false,
    });

    const docsPrefix = `${API_PREFIX}/docs`;
    app.addHook('onRequest', async (req, reply) => {
      if (req.url.startsWith(docsPrefix)) {
        await reply.helmet({ contentSecurityPolicy: false });
      } else {
        await reply.helmet();
      }
    });
  },
  { name: 'security' },
);
