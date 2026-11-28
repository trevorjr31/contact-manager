import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from './client';
import { SESSION_KEY } from './auth';

/**
 * Builds the app's QueryClient. A factory rather than a module singleton, so each test gets a
 * fresh cache.
 *
 * A 401 from any request means the session has expired or gone. Clearing the cached session makes
 * <RequireAuth> send the user to /login, remembering where they were, so they come back after
 * signing in.
 */
export function createQueryClient(opts: { retry?: boolean } = {}): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: onAnyError }),
    mutationCache: new MutationCache({ onError: onAnyError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Retry only what might succeed on retry: network errors and 5xx. Never 4xx.
        retry:
          opts.retry === false
            ? false
            : (failureCount, err) =>
                failureCount < 2 && (!isApiError(err) || err.status === 0 || err.status >= 500),
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });

  function onAnyError(err: unknown) {
    if (isApiError(err) && err.status === 401 && err.code === 'UNAUTHENTICATED') {
      client.setQueryData(SESSION_KEY, null);
    }
  }

  return client;
}
