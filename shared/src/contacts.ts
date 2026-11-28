/**
 * The contacts API contract, as TypeBox schemas. Each schema is plain JSON Schema with a TypeScript
 * type attached, so one definition gives:
 *  - Fastify request validation and response serialization (API)
 *  - the OpenAPI document (step 5)
 *  - the same validation in the browser, via `typebox/value` (UI, step 6)
 *  - the static types both sides compile against
 */
import { Type, type Static } from 'typebox';

// ---------------------------------------------------------------------------
// Limits (exported so the UI can show them, e.g. maxLength on inputs)
// ---------------------------------------------------------------------------

export const NAME_MIN = 2;
export const NAME_MAX = 50;
export const EMAIL_MAX = 254; // RFC 5321 path limit
export const TAG_MAX = 30;
export const TAGS_MAX = 20;
export const SEARCH_MAX = 100;
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;

/** No leading or trailing whitespace, and no line breaks. Clients trim before sending. */
export const TRIMMED = '^\\S(?:.*\\S)?$';
/**
 * Deliberately loose: one `@`, no whitespace, and a dot in the domain. A full RFC 5322 regex
 * rejects real addresses and accepts nonsense. The only real proof an address works is
 * sending to it. A plain `pattern` (not `format: email`) means Ajv and the browser apply
 * exactly the same rule.
 */
export const EMAIL = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$';
/** E.164: `+`, a country code starting with 1–9, at most 15 digits in total. */
export const E164 = '^\\+[1-9]\\d{1,14}$';

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/** Fields the contact list can be sorted by. Every sort ends with a unique key, so the order is fully determined. */
export const CONTACT_SORT_FIELDS = [
  'lastName',
  'firstName',
  'email',
  'createdAt',
  'updatedAt',
] as const;
export type ContactSortField = (typeof CONTACT_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const Name = (description: string) =>
  Type.String({ minLength: NAME_MIN, maxLength: NAME_MAX, pattern: TRIMMED, description });

/** Request body for create (POST) and full replacement (PUT). The server owns all other fields. */
export const ContactInputSchema = Type.Object(
  {
    firstName: Name('Given name'),
    lastName: Name('Family name'),
    email: Type.String({
      maxLength: EMAIL_MAX,
      pattern: EMAIL,
      description: 'Unique across contacts, ignoring case and accents',
    }),
    phone: Type.Optional(
      Type.String({ pattern: E164, description: 'E.164, e.g. +14155552671. Omit to clear.' }),
    ),
    tags: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: TAG_MAX, pattern: TRIMMED }), {
        maxItems: TAGS_MAX,
        uniqueItems: true,
        description: 'Omit or send [] for no tags',
      }),
    ),
  },
  { additionalProperties: false },
);
export type ContactInput = Static<typeof ContactInputSchema>;

export const ContactSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  firstName: Type.String(),
  lastName: Type.String(),
  email: Type.String(),
  phone: Type.Optional(Type.String()),
  tags: Type.Array(Type.String()),
  version: Type.Integer({
    minimum: 1,
    description: 'Concurrency token. Also sent as the ETag header.',
  }),
  createdAt: Type.String({ format: 'date-time', description: 'UTC, ISO 8601' }),
  updatedAt: Type.String({ format: 'date-time', description: 'UTC, ISO 8601' }),
});
export type Contact = Static<typeof ContactSchema>;

/** Defaults for omitted list parameters. They appear in the schema and the OpenAPI doc, and are applied in the route. */
export const LIST_DEFAULTS = {
  page: 1,
  pageSize: PAGE_SIZE_DEFAULT,
  sort: 'lastName',
  order: 'asc',
} as const satisfies { page: number; pageSize: number; sort: ContactSortField; order: SortOrder };

export const ContactListQuerySchema = Type.Object(
  {
    q: Type.Optional(
      Type.String({
        maxLength: SEARCH_MAX,
        description: 'Each word must prefix-match first name, last name or email',
      }),
    ),
    page: Type.Optional(
      Type.Integer({ minimum: 1, default: LIST_DEFAULTS.page, description: '1-based' }),
    ),
    pageSize: Type.Optional(
      Type.Integer({ minimum: 1, maximum: PAGE_SIZE_MAX, default: LIST_DEFAULTS.pageSize }),
    ),
    sort: Type.Optional(Type.Enum(CONTACT_SORT_FIELDS, { default: LIST_DEFAULTS.sort })),
    order: Type.Optional(Type.Enum(SORT_ORDERS, { default: LIST_DEFAULTS.order })),
  },
  { additionalProperties: false },
);
export type ContactListQuery = Static<typeof ContactListQuerySchema>;

export const ContactListSchema = Type.Object({
  items: Type.Array(ContactSchema),
  page: Type.Integer(),
  pageSize: Type.Integer(),
  total: Type.Integer({ description: 'Matching contacts across all pages' }),
  totalPages: Type.Integer(),
});
export type ContactList = Static<typeof ContactListSchema>;

export const ContactIdParamsSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
});
