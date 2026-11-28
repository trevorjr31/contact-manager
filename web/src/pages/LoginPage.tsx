import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useLogin, useSession } from '../api/auth';
import { isApiError } from '../api/client';
import { safeNextPath } from '../auth/safeNext';
import { Field } from '../components/Field';
import { usePageTitle } from '../components/usePageTitle';

export function LoginPage() {
  usePageTitle('Sign in');
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));
  const session = useSession();
  const login = useLogin();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState<{ email?: string; password?: string }>({});

  if (session.data) return <Navigate to={next} replace />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (login.isPending) return; // ignore double submits
    const errs = {
      ...(!email.trim() && { email: 'Enter your email' }),
      ...(!password && { password: 'Enter your password' }),
    };
    setMissing(errs);
    if (Object.keys(errs).length) return;
    login.mutate(
      { email: email.trim(), password },
      { onSuccess: () => void navigate(next, { replace: true }) },
    );
  };

  const error = login.error;
  const errorMessage = !error
    ? null
    : isApiError(error) && (error.status === 401 || error.status === 429 || error.status === 0)
      ? error.message
      : 'Something went wrong while signing in. Please try again.';

  return (
    <div className="auth">
      <div className="card">
        <h1>Sign in</h1>
        {searchParams.get('next') && !errorMessage && (
          <p className="muted">Please sign in to continue.</p>
        )}
        {errorMessage && (
          <div className="alert alert--error" role="alert">
            {errorMessage}
          </div>
        )}
        <form className="form" onSubmit={onSubmit} noValidate>
          <Field
            name="email"
            label="Email"
            type="email"
            autoComplete="username"
            required
            value={email}
            error={missing.email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            error={missing.password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="form__actions">
            <button
              type="submit"
              className="btn btn--primary"
              disabled={login.isPending}
              aria-busy={login.isPending}
            >
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
