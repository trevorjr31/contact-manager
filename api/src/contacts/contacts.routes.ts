import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  API_PREFIX,
  ApiErrorSchema,
  ContactIdParamsSchema,
  ContactInputSchema,
  ContactListQuerySchema,
  ContactListSchema,
  ContactSchema,
  ERROR_CODES,
} from '@contacts/shared';
import { etagFor, parseIfMatch } from '../http/etag.js';
import { HttpError } from '../http/http-error.js';
import { toContactDto } from './contact.dto.js';
import { ContactsRepository } from './contacts.repository.js';

const errors = { '4xx': ApiErrorSchema, '5xx': ApiErrorSchema };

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
        summary: 'List contacts (paginated, searchable, sortable)',
        querystring: ContactListQuerySchema,
        response: { 200: ContactListSchema, ...errors },
      },
    },
    async (req) => {
      const { page, pageSize } = req.query;
      const { items, total } = await repo.list(req.query);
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
        summary: 'Create a contact',
        body: ContactInputSchema,
        response: { 201: ContactSchema, ...errors },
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
        summary: 'Get a contact',
        params: ContactIdParamsSchema,
        response: { 200: ContactSchema, ...errors },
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
        summary: 'Replace a contact (requires If-Match)',
        params: ContactIdParamsSchema,
        body: ContactInputSchema,
        response: { 200: ContactSchema, ...errors },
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
        summary: 'Delete a contact (If-Match optional)',
        params: ContactIdParamsSchema,
        response: { 204: { type: 'null' }, ...errors },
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
