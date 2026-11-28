import { Link } from 'react-router';
import { usePageTitle } from '../components/usePageTitle';

export function NotFoundPage({ what = 'page' }: { what?: 'page' | 'contact' }) {
  usePageTitle(what === 'contact' ? 'Contact not found' : 'Page not found');
  return (
    <div className="state">
      <h1 className="state__title">
        {what === 'contact' ? 'Contact not found' : 'Page not found'}
      </h1>
      <p className="muted">
        {what === 'contact'
          ? 'It may have been deleted, or the link is wrong.'
          : "The page you're looking for doesn't exist."}
      </p>
      <Link to="/contacts" className="btn">
        Go to contacts
      </Link>
    </div>
  );
}
