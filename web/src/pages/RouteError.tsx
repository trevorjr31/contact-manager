import { Link } from 'react-router';

/** Last-resort boundary for render errors, so a bug shows a recoverable page instead of a blank screen. */
export function RouteError() {
  return (
    <main className="main">
      <div className="state state--error" role="alert">
        <h1 className="state__title">Something went wrong</h1>
        <p>An unexpected error occurred on this page.</p>
        <Link to="/contacts" className="btn" reloadDocument>
          Reload contacts
        </Link>
      </div>
    </main>
  );
}
