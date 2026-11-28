import type { Contact as ContactDto } from '@contacts/shared';
import type { Contact } from './contact.model.js';

/** Domain → wire. Dates become ISO 8601 UTC strings (`…Z`). */
export function toContactDto(c: Contact): ContactDto {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email,
    ...(c.phone !== undefined && { phone: c.phone }),
    tags: c.tags,
    version: c.version,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
