import { Type, type Static } from 'typebox';
import { EMAIL_MAX } from './contacts.js';

/** Name of the httpOnly session cookie that holds the JWT. */
export const SESSION_COOKIE = 'session';

export const LoginRequestSchema = Type.Object(
  {
    email: Type.String({ minLength: 1, maxLength: EMAIL_MAX }),
    // An upper bound stops someone making the server hash megabytes of input.
    password: Type.String({ minLength: 1, maxLength: 256 }),
  },
  { additionalProperties: false },
);
export type LoginRequest = Static<typeof LoginRequestSchema>;

export const UserSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  email: Type.String(),
  name: Type.String(),
});
export type User = Static<typeof UserSchema>;

/** Returned by login and `GET /api/auth/me`. The token itself is only ever in the httpOnly cookie. */
export const SessionSchema = Type.Object({
  user: UserSchema,
  expiresAt: Type.String({
    format: 'date-time',
    description: 'When the session cookie expires (UTC)',
  }),
});
export type Session = Static<typeof SessionSchema>;
