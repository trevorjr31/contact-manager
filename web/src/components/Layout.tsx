import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useLogout, useSession } from '../api/auth';
import { useNotify } from './notify';

export function Layout() {
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  const notify = useNotify();

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="header">
        <div className="header__inner">
          <Link to="/contacts" className="brand">
            Contacts
          </Link>
          {session.data && (
            <nav aria-label="Account" className="header__nav">
              <NavLink to="/contacts" end className="header__link">
                All contacts
              </NavLink>
              <span className="header__user" title={session.data.user.email}>
                {session.data.user.name}
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={logout.isPending}
                onClick={() =>
                  logout.mutate(undefined, {
                    onSettled: () => {
                      notify('You have signed out.', 'info');
                      void navigate('/login', { replace: true });
                    },
                  })
                }
              >
                Sign out
              </button>
            </nav>
          )}
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
