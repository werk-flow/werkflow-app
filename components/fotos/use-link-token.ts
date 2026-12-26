import { useSyncExternalStore } from 'react';

/**
 * A new hash is a history entry the router does not know, and „Zurück“ from „Datenschutz“ to such an entry would change
 * only the address. The router's own `replaceState` writes the page into it.
 */
function giveEntryToRouter(): void {
  if (window.history.state === null) window.history.replaceState(null, '', window.location.href);
}

function subscribeToHash(listener: () => void): () => void {
  const onHashChange = () => {
    giveEntryToRouter();
    listener();
  };
  window.addEventListener('hashchange', onHashChange);
  return () => window.removeEventListener('hashchange', onHashChange);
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
