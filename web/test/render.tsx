import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createQueryClient } from '../src/api/queryClient';
import { AnnouncerProvider } from '../src/components/Announcer';
import { routes } from '../src/router';

/** Renders the whole app (real routes, providers and pages) at `path`, against the fake API. */
export function renderApp(path: string) {
  const queryClient = createQueryClient({ retry: false });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <AnnouncerProvider>
        <RouterProvider router={router} />
      </AnnouncerProvider>
    </QueryClientProvider>,
  );
  /** Current URL inside the memory router, e.g. `/contacts?q=ada`. */
  const location = () => router.state.location.pathname + router.state.location.search;
  return { ...utils, user, router, queryClient, location };
}
