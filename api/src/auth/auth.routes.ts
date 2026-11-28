import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { CookieSerializeOptions } from '@fastify/cookie';
import {
  API_PREFIX,
  ApiErrorSchema,
  ERROR_CODES,
  LoginRequestSchema,
  SESSION_COOKIE,
  SessionSchema,
} from '@contacts/shared';
import type { Config } from '../config.js';
import { HttpError } from '../http/http-error.js';
import { getDummyHash, verifyPassword } from './password.js';
import { toUser, UsersRepository } from './users.repository.js';

const errors = { '4xx': ApiErrorSchema, '5xx': ApiErrorSchema };

export const authRoutes: FastifyPluginAsyncTypebox<{ config: Config }> = async (
  app,
  { config },
) => {
  const users = new UsersRepository(app.mongo.db);

  const cookieOptions: CookieSerializeOptions = {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: API_PREFIX,
  };

  app.post(
    '/auth/login',
    {
      schema: {
        summary: 'Sign in; sets the httpOnly session cookie',
        body: LoginRequestSchema,
        response: { 200: SessionSchema, ...errors },
      },
      // Slows down password guessing. The limit is per client IP. With more than one
      // instance, the counter needs a shared store (Redis); see README.
      config: { rateLimit: { max: config.loginRateLimitPerMinute, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const user = await users.findByEmailForLogin(req.body.email);
      // Always run one scrypt verification, even for an unknown email, so timing doesn't
      // reveal which emails have accounts. The error message doesn't say which part was wrong.
      const ok = await verifyPassword(
        req.body.password,
        user?.passwordHash ?? (await getDummyHash()),
      );
      if (!user || !ok) {
        throw new HttpError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Email or password is incorrect');
      }

      const token = await reply.jwtSign({ sub: user._id });
      // Read expiry back from the signed token so login and /me always report the same instant.
      const { exp } = app.jwt.decode<{ exp: number }>(token) ?? { exp: 0 };
      const expiresAt = new Date(exp * 1000);
      req.log.info({ userId: user._id }, 'user signed in');
      return reply
        .setCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: config.sessionTtlSeconds })
        .send({ user: toUser(user), expiresAt: expiresAt.toISOString() });
    },
  );

  app.post(
    '/auth/logout',
    {
      schema: {
        summary: 'Sign out; clears the session cookie',
        response: { 204: { type: 'null' }, ...errors },
      },
    },
    async (_req, reply) => {
      // Stateless JWTs can't be revoked on the server. Clearing the cookie ends the browser
      // session, and a copied token stays valid until it expires (see README trade-offs).
      return reply.clearCookie(SESSION_COOKIE, cookieOptions).code(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      onRequest: app.authenticate,
      schema: {
        summary: 'Current session (the UI calls this on load)',
        response: { 200: SessionSchema, ...errors },
      },
    },
    async (req, reply) => {
      // A database lookup here (unlike other routes) means a deleted user finds out at the next page load.
      const user = await users.findById(req.user.sub);
      if (!user) {
        reply.clearCookie(SESSION_COOKIE, cookieOptions);
        throw new HttpError(401, ERROR_CODES.UNAUTHENTICATED, 'Please sign in to continue.');
      }
      return { user, expiresAt: new Date(req.user.exp * 1000).toISOString() };
    },
  );
};
