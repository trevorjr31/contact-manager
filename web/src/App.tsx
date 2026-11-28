import { useEffect, useState } from 'react';
import { API_PREFIX } from '@contacts/shared';

type Status = 'checking' | 'ok' | 'down';

/** Placeholder shell. It confirms the UI can reach the API through the dev proxy. */
export function App() {
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`${API_PREFIX}/health`, { signal: ctrl.signal })
      .then((r) => setStatus(r.ok ? 'ok' : 'down'))
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setStatus('down');
      });
    return () => ctrl.abort();
  }, []);

  return (
    <main>
      <h1>Contacts</h1>
      <p role="status">API: {status}</p>
    </main>
  );
}
