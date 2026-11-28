import { useEffect } from 'react';

/** Each page sets its own <title>, so browser tabs, history and screen readers can tell pages apart. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Contacts`;
  }, [title]);
}
