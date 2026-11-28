import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnnouncerContext, type Tone } from './notify';

interface Notice {
  id: number;
  message: string;
  tone: Tone;
}

/**
 * Short confirmations ("Contact saved"), shown as a toast and read out by screen readers through
 * a polite live region. The provider sits above the router, so a notice raised just before a
 * navigation survives it.
 */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const nextId = useRef(0);

  const notify = useCallback((message: string, tone: Tone = 'success') => {
    nextId.current += 1;
    setNotice({ id: nextId.current, message, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <AnnouncerContext.Provider value={notify}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {notice && (
          <div key={notice.id} className={`toast toast--${notice.tone}`}>
            {notice.message}
            <button
              type="button"
              className="toast__close"
              aria-label="Dismiss"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </AnnouncerContext.Provider>
  );
}
