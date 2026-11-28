import { createContext, useContext } from 'react';

export type Tone = 'success' | 'info';

export const AnnouncerContext = createContext<(message: string, tone?: Tone) => void>(() => {});

/** Shows a short toast that is also announced to screen readers. See <AnnouncerProvider>. */
export const useNotify = () => useContext(AnnouncerContext);
