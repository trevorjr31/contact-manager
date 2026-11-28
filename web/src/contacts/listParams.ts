import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Value } from 'typebox/value';
import { ContactListQuerySchema, LIST_DEFAULTS, type ContactListQuery } from '@contacts/shared';

export const LAST_LIST_URL_KEY = 'contacts:lastListUrl';

/** `undefined` removes a parameter (back to its default). */
export type ListParamsPatch = { [K in keyof ContactListQuery]?: ContactListQuery[K] | undefined };

/**
 * Search, sort and page live in the URL (`/contacts?q=smith&sort=email&page=2`), so they survive
 * a refresh, Back/Forward and copied links. A hand-edited invalid value is dropped and falls
 * back to its default, instead of producing an API 400.
 */
export function useListParams() {
  const [searchParams, setSearchParams] = useSearchParams();

  const params = useMemo(() => {
    const raw: Record<string, unknown> = {};
    for (const key of ['q', 'page', 'pageSize', 'sort', 'order'] as const) {
      const value = searchParams.get(key);
      if (value === null || value === '') continue;
      const candidate = key === 'page' || key === 'pageSize' ? Number(value) : value;
      if (Value.Check(ContactListQuerySchema, { [key]: candidate })) raw[key] = candidate;
    }
    return { ...LIST_DEFAULTS, ...raw } as Required<Omit<ContactListQuery, 'q'>> & { q?: string };
  }, [searchParams]);

  /** Changes some parameters. Omits defaults from the URL to keep it short. Search changes use `replace` so typing doesn't flood history. */
  const update = useCallback(
    (patch: ListParamsPatch, opts: { replace?: boolean } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            const isDefault =
              v === undefined || v === '' || LIST_DEFAULTS[k as keyof typeof LIST_DEFAULTS] === v;
            if (isDefault) next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: opts.replace ?? false },
      );
    },
    [setSearchParams],
  );

  return { params, update };
}

/** The list URL to go "back" to from detail and form pages, so search, sort and page are kept. */
export function lastListUrl(): string {
  try {
    return sessionStorage.getItem(LAST_LIST_URL_KEY) ?? '/contacts';
  } catch {
    return '/contacts';
  }
}

export function rememberListUrl(url: string): void {
  try {
    sessionStorage.setItem(LAST_LIST_URL_KEY, url);
  } catch {
    // Storage blocked (e.g. private mode). The Back link falls back to /contacts.
  }
}
