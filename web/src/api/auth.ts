import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginRequest, Session } from '@contacts/shared';
import { apiRequest, isApiError } from './client';

export const SESSION_KEY = ['session'] as const;

/** The current session, or `null` if signed out. A 401 isn't an error here; it just means "no session". */
export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }): Promise<Session | null> => {
      try {
        return await apiRequest<Session>('/auth/me', { signal });
      } catch (err) {
        if (isApiError(err) && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) =>
      apiRequest<Session>('/auth/login', { method: 'POST', body }),
    onSuccess: (session) => qc.setQueryData(SESSION_KEY, session),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest<void>('/auth/logout', { method: 'POST' }),
    // Drop every cached contact, so nothing from this session survives in memory.
    onSettled: () => {
      qc.clear();
      qc.setQueryData(SESSION_KEY, null);
    },
  });
}
