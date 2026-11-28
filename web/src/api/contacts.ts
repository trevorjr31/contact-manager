import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Contact, ContactInput, ContactList, ContactListQuery } from '@contacts/shared';
import { apiRequest } from './client';

export const contactKeys = {
  all: ['contacts'] as const,
  lists: () => [...contactKeys.all, 'list'] as const,
  list: (q: ContactListQuery) => [...contactKeys.lists(), q] as const,
  detail: (id: string) => [...contactKeys.all, 'detail', id] as const,
};

function toQueryString(q: ContactListQuery): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== '') params.set(k, String(v));
  }
  return params.toString();
}

export function useContactList(query: ContactListQuery) {
  return useQuery({
    queryKey: contactKeys.list(query),
    queryFn: ({ signal }) =>
      apiRequest<ContactList>(`/contacts?${toQueryString(query)}`, { signal }),
    // Keep showing the current page while the next one loads, instead of flashing a spinner.
    placeholderData: keepPreviousData,
  });
}

export function useContact(id: string) {
  return useQuery({
    queryKey: contactKeys.detail(id),
    queryFn: ({ signal }) => apiRequest<Contact>(`/contacts/${id}`, { signal }),
  });
}

/** Fetch the latest copy from the server, bypassing the cache (used to resolve conflicts). */
export function fetchLatestContact(id: string) {
  return apiRequest<Contact>(`/contacts/${id}`);
}

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ContactInput) =>
      apiRequest<Contact>('/contacts', { method: 'POST', body: input }),
    onSuccess: (contact) => {
      qc.setQueryData(contactKeys.detail(contact.id), contact);
      void qc.invalidateQueries({ queryKey: contactKeys.lists() });
    },
  });
}

export function useUpdateContact(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version }: { input: ContactInput; version: number }) =>
      apiRequest<Contact>(`/contacts/${id}`, {
        method: 'PUT',
        body: input,
        ifMatchVersion: version,
      }),
    onSuccess: (contact) => {
      qc.setQueryData(contactKeys.detail(id), contact);
      void qc.invalidateQueries({ queryKey: contactKeys.lists() });
    },
  });
}

export function useDeleteContact(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: number) =>
      apiRequest<void>(`/contacts/${id}`, { method: 'DELETE', ifMatchVersion: version }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: contactKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: contactKeys.lists() });
    },
  });
}
