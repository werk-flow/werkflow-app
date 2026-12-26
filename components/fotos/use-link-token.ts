import { useSyncExternalStore } from 'react';

function subscribeToHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/**
 * The secret of a photo link, which stands after the `#`: null until the browser took over, because the server never
 * sees it, and empty without a link.
 */
export const useLinkToken = (): string | null =>
  useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1),
    () => null,
  );
