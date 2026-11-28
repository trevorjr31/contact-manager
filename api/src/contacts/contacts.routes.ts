import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  API_PREFIX,
  ContactIdParamsSchema,
  ContactInputSchema,
  ContactListQuerySchema,
  ContactListSchema,
  ContactSchema,
  ERROR_CODES,
  LIST_DEFAULTS,
} from '@contacts/shared';
import { etagFor, parseIfMatch } from '../http/etag.js';
import {
  COOKIE_SECURITY,
  described,
  errorResponses,
  ETAG_HEADER,
  IfMatchHeadersSchema,
  NO_CONTENT,
} from '../http/schema-docs.js';
import { HttpError } from '../http/http-error.js';
import { toContactDto } from './contact.dto.js';
import { ContactsRepository } from './contacts.repository.js';

/**
 * REST resource `/api/contacts`. These handlers only translate HTTP to and from
 * repository calls. Validation happens in the schemas, and errors are mapped
 * in `http/errors.ts`.
 */
export const contactsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const repo = new ContactsRepository(app.mongo.db);

  // Every contacts route needs a session. Running in onRequest means an unauthenticated caller
  // gets 401 before the body is parsed or validated, so it learns nothing about the API's rules.
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/contacts',
    {
      schema: {
        tags: ['contacts'],
        summary: 'List contacts (paginated, searchable, sortable)',
        description:
          'Sorting always ends with a unique key, so pages never overlap or skip rows. Unknown or out-of-range parameters return 400.',
        security: COOKIE_SECURITY,
        querystring: ContactListQuerySchema,
        response: {
          200: described(ContactListSchema, 'One page of contacts'),
          ...errorResponses(400, 401),
        },
      },
    },
    async (req) => {
      // Ajv has already filled defaults in. Spreading LIST_DEFAULTS again just gives the type system that guarantee.
      const query = { ...LIST_DEFAULTS, ...req.query };
      const { page, pageSize } = query;
      const { items, total } = await repo.list(query);
      return {
        items: items.map(toContactDto),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      };
    },
  );

  app.post(
    '/contacts',
    {
      schema: {
        tags: ['contacts'],
        summary: 'Create a contact',
        security: COOKIE_SECURITY,
        body: ContactInputSchema,
        response: {
          201: described(ContactSchema, 'Created', {
            ...ETAG_HEADER,
            Location: { type: 'string', description: 'URL of the new contact' },
          }),
          ...errorResponses(400, 401, 409, 413, 415, 422),
        },
      },
    },
    async (req, reply) => {
      const contact = await repo.create(req.body);
      return reply
        .code(201)
        .header('location', `${API_PREFIX}/contacts/${contact.id}`)
        .header('etag', etagFor(contact.version))
        .send(toContactDto(contact));
    },
  );

  app.get(
    '/contacts/:id',
    {
      schema: {
        tags: ['contacts'],
        summary: 'Get a contact',
        security: COOKIE_SECURITY,
        params: ContactIdParamsSchema,
        response: {
          200: described(ContactSchema, 'The contact', ETAG_HEADER),
          ...errorResponses(400, 401, 404),
        },
      },
    },
    async (req, reply) => {
      const contact = await repo.findById(req.params.id);
      if (!contact) {
        throw new HttpError(404, ERROR_CODES.NOT_FOUND, `Contact ${req.params.id} not found`);
      }
      return reply.header('etag', etagFor(contact.version)).send(toContactDto(contact));
    },
  );

  app.put(
    '/contacts/:id',
    {
      schema: {
        tags: ['contacts'],
        summary: 'Replace a contact (requires If-Match)',
        description:
          'Full replacement of the writable fields. An omitted `phone` or `tags` is cleared.',
        security: COOKIE_SECURITY,
        params: ContactIdParamsSchema,
        headers: IfMatchHeadersSchema(true),
        body: ContactInputSchema,
        response: {
          200: described(ContactSchema, 'Updated; the version has gone up by 1', ETAG_HEADER),
          ...errorResponses(400, 401, 404, 409, 412, 413, 415, 422, 428),
        },
      },
    },
    async (req, reply) => {
      // An update without a precondition could silently overwrite someone else's change
      // (a lost update), so If-Match is required here rather than optional.
      const expected = parseIfMatch(req.headers['if-match']);
      if (expected === undefined) {
        throw new HttpError(
          428,
          ERROR_CODES.PRECONDITION_REQUIRED,
          'Updates require an If-Match header with the ETag from your last read',
        );
      }
      const contact = await repo.update(req.params.id, expected, req.body);
      return reply.header('etag', etagFor(contact.version)).send(toContactDto(contact));
    },
  );

  app.delete(
    '/contacts/:id',
    {
      schema: {
        tags: ['contacts'],
        summary: 'Delete a contact (If-Match optional)',
        security: COOKIE_SECURITY,
        params: ContactIdParamsSchema,
        headers: IfMatchHeadersSchema(false),
        response: { 204: NO_CONTENT, ...errorResponses(400, 401, 404, 412) },
      },
    },
    async (req, reply) => {
      // If-Match is optional for delete. The UI sends it, so a contact changed since the
      // user confirmed isn't deleted unseen. Scripts can delete unconditionally.
      await repo.delete(req.params.id, parseIfMatch(req.headers['if-match']));
      return reply.code(204).send(null);
    },
  );
};
