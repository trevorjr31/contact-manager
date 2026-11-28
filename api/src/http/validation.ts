import { Ajv, type Options } from 'ajv';
import addFormatsModule from 'ajv-formats';
import type { FastifySchemaCompiler } from 'fastify';

// ajv-formats is CommonJS. Under NodeNext the default import is the whole `module.exports`.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

const common: Options = {
  allErrors: true,
  // Fastify's default (`removeAdditional: true`) silently drops unknown fields. We reject them
  // instead, so a client typo (`firstname`) or a client trying to write a server-owned field
  // (`version`, `id`) fails loudly instead of being ignored.
  removeAdditional: false,
  useDefaults: true,
};

/** JSON bodies already carry types, so nothing is coerced: `"tags": "vip"` is an error, not `["vip"]`. */
const bodyAjv = addFormats(new Ajv({ ...common, coerceTypes: false }));
/** Query strings, path params and headers are always strings, so `?page=2` is coerced to a number. */
const stringlyAjv = addFormats(new Ajv({ ...common, coerceTypes: true }));

const cache = new WeakMap<object, ReturnType<Ajv['compile']>>();

export const validatorCompiler: FastifySchemaCompiler<object> = ({ schema, httpPart }) => {
  let fn = cache.get(schema);
  if (!fn) {
    fn = (httpPart === 'body' ? bodyAjv : stringlyAjv).compile(schema);
    cache.set(schema, fn);
  }
  return fn;
};
