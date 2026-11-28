/** Fields the contact list can be sorted by. Every sort ends with a unique key, so order is fully determined. */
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
