import fp from 'fastify-plugin';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { FastifyRequest } from 'fastify';
import { ERROR_CODES, SESSION_COOKIE } from '@contacts/shared';
import type { Config } from '../config.js';
import { HttpError } from '../http/http-error.js';

export const JWT_ISSUER = 'contacts-api';
export const JWT_AUDIENCE = 'contacts-web';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string; iat: number; exp: number };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    /** onRequest/preHandler hook: rejects the request with 401 unless it carries a valid session cookie. */
    authenticate(req: FastifyRequest): Promise<void>;
  }
}

/**
 * Sessions are stateless JWTs (HS256) carried in an httpOnly cookie:
 *  - httpOnly: page JavaScript can't read the token, so an XSS bug can't steal it.
 *  - SameSite=Strict, plus the API accepting only application/json: a cross-site page can't make
 *    the browser send an authenticated write. That is the CSRF protection (see README).
 *  - Secure in production.
 *  - Path=/api: the cookie isn't sent with requests for static assets.
 */
export const authPlugin = fp<{ config: Config }>(
  async (app, { config }) => {
    await app.register(cookie);
    await app.register(jwt, {
      secret: config.jwtSecret,
      cookie: { cookieName: SESSION_COOKIE, signed: false },
      sign: {
        algorithm: 'HS256',
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        expiresIn: config.sessionTtlSeconds,
      },
      // Pinning the algorithm, issuer and audience rejects tokens signed another way
      // (e.g. `alg: none`) or minted for a different service with the same secret.
      verify: { algorithms: ['HS256'], allowedIss: JWT_ISSUER, allowedAud: JWT_AUDIENCE },
    });

    app.decorate('authenticate', async (req: FastifyRequest) => {
      try {
        // Cookie only. A bearer token in the Authorization header isn't accepted (see README).
        await req.jwtVerify({ onlyCookie: true });
      } catch (err) {
        const expired = (err as { code?: string }).code === 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED';
        throw new HttpError(
          401,
          ERROR_CODES.UNAUTHENTICATED,
          expired
            ? 'Your session has expired. Please sign in again.'
            : 'Please sign in to continue.',
        );
      }
    });
  },
  { name: 'auth' },
);
