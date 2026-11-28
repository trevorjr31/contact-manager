import { E164, EMAIL, TRIMMED } from './contacts.js';
import type { FieldIssue } from './errors.js';

/**
 * Validation errors from Ajv (server) and from TypeBox's `Value.Errors` (browser) share this
 * shape, so one formatter gives the same field paths and messages on both sides.
 */
export interface SchemaError {
  keyword: string;
  instancePath: string;
  params: Record<string, unknown>;
  message?: string | undefined;
}

const PATTERN_MESSAGES: Record<string, string> = {
  [TRIMMED]: 'must not start or end with whitespace',
  [EMAIL]: 'must be a valid email address',
  [E164]: 'must be in E.164 format, e.g. +14155552671',
};

/** `/tags/2` becomes `tags.2`. A `prefix` such as `query` gives `query.pageSize`. */
function fieldPath(instancePath: string, prefix?: string): string {
  const path = instancePath
    .split('/')
    .filter(Boolean)
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'));
  return [prefix, ...path].filter(Boolean).join('.');
}

function describe(err: SchemaError): { extra?: string; message: string } {
  const p = err.params;
  switch (err.keyword) {
    case 'required':
      return { extra: String(p.missingProperty), message: 'is required' };
    case 'additionalProperties':
      return { extra: String(p.additionalProperty), message: 'is not an allowed field' };
    case 'pattern':
      return { message: PATTERN_MESSAGES[String(p.pattern)] ?? 'has an invalid format' };
    case 'minLength':
      return { message: `must be at least ${String(p.limit)} characters` };
    case 'maxLength':
      return { message: `must be at most ${String(p.limit)} characters` };
    case 'minimum':
      return { message: `must be at least ${String(p.limit)}` };
    case 'maximum':
      return { message: `must be at most ${String(p.limit)}` };
    case 'type':
      return { message: `must be ${String(p.type)}` };
    case 'maxItems':
      return { message: `must have at most ${String(p.limit)} items` };
    case 'uniqueItems':
      return { message: 'must not contain duplicates' };
    case 'enum':
      return {
        message: `must be one of: ${(p.allowedValues as unknown[] | undefined)?.join(', ') ?? ''}`,
      };
    default:
      return { message: err.message ?? 'is invalid' };
  }
}

/** Turns schema errors into `{ field, message }` pairs, one per field (the first error wins). */
export function toFieldIssues(errors: readonly SchemaError[], prefix?: string): FieldIssue[] {
  const byField = new Map<string, string>();
  for (const err of errors) {
    const { extra, message } = describe(err);
    const base = fieldPath(err.instancePath, prefix);
    const field = extra ? [base, extra].filter(Boolean).join('.') : base || (prefix ?? 'body');
    if (!byField.has(field)) byField.set(field, message);
  }
  return [...byField].map(([field, message]) => ({ field, message }));
}
