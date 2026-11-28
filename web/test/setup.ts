import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './fakeApi';

// jsdom has no <dialog> modal support. This minimal stand-in keeps the `open` state and the
// `:modal`-style behaviour the components rely on (showModal opens, close closes).
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  // The app calls fetch('/api/...'), as a browser resolves it against the page. Node's fetch
  // needs an absolute URL. This wraps whatever fetch is installed (MSW's, after listen()).
  const fetchImpl = globalThis.fetch;
  globalThis.fetch = (input, init) =>
    fetchImpl(
      typeof input === 'string' && input.startsWith('/')
        ? new URL(input, window.location.origin).toString()
        : input,
      init,
    );
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  sessionStorage.clear();
});

afterAll(() => server.close());
