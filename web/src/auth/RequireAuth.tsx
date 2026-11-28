import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession } from '../api/auth';
import { ErrorState } from '../components/ErrorState';

/**
 * Gate for signed-in pages. With no session, it redirects to /login?next=<current page>, so the
 * user comes back to the same page, search, sort and all. This covers a session that expires
 * mid-use too: any 401 clears the cached session (see queryClient.ts), and this re-renders.
 */
export function RequireAuth() {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) {
    return (
      <div className="state" aria-busy="true">
        <p>Loading…</p>
      </div>
    );
  }
  if (session.isError)
    return <ErrorState error={session.error} onRetry={() => void session.refetch()} />;
  if (!session.data) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}
