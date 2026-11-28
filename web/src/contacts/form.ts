import { Value } from 'typebox/value';
import {
  ContactInputSchema,
  toFieldIssues,
  type Contact,
  type ContactInput,
} from '@contacts/shared';

/** What the form inputs hold: plain strings, with tags as a comma-separated list. */
export interface ContactFormValues {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  tags: string;
}

export type ContactField = keyof ContactFormValues;
export type FieldErrors = Partial<Record<ContactField, string>>;

export const FIELD_LABELS: Record<ContactField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  tags: 'Tags',
};

export const EMPTY_FORM: ContactFormValues = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  tags: '',
};

export function toFormValues(c: Contact): ContactFormValues {
  return {
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email,
    phone: c.phone ?? '',
    tags: c.tags.join(', '),
  };
}

/** Form → API body. Trims (the API rejects surrounding whitespace), omits a blank phone, and de-duplicates tags. */
export function toContactInput(v: ContactFormValues): ContactInput {
  const tags = [
    ...new Set(
      v.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  const phone = v.phone.replace(/[\s()-]/g, '');
  return {
    firstName: v.firstName.trim(),
    lastName: v.lastName.trim(),
    email: v.email.trim(),
    ...(phone && { phone }),
    tags,
  };
}

/**
 * Client-side validation with the same TypeBox schema and message formatter the API uses, so the
 * browser shows exactly the messages the server would. It's only a convenience: the API is still
 * the source of truth, and its 422/409 responses are shown the same way.
 */
export function validateContact(v: ContactFormValues): FieldErrors {
  const input = toContactInput(v);
  const issues = toFieldIssues([...Value.Errors(ContactInputSchema, input)]);
  const errors: FieldErrors = {};
  for (const { field, message } of issues) {
    const root = field.split('.')[0] as ContactField;
    errors[root] ??= errorSentence(field, message);
  }
  return errors;
}

/**
 * Turns a schema issue into a full sentence ("First name must be at least 2 characters"). The
 * same text appears next to the field and in the error summary. A problem with one tag
 * (`tags.2`) names that tag.
 */
export function errorSentence(field: string, message: string): string {
  const [root, index] = field.split('.') as [ContactField, string | undefined];
  if (index !== undefined) return `Tag ${Number(index) + 1} ${message}`;
  return `${FIELD_LABELS[root] ?? root} ${message}`;
}

/** Field-level differences between two versions of a contact, for showing what changed in a conflict. */
export function changedFields(a: ContactFormValues, b: ContactFormValues): ContactField[] {
  return (Object.keys(FIELD_LABELS) as ContactField[]).filter((k) => a[k] !== b[k]);
}
