'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether the media `query` matches, following changes. False while the server renders and the page
 * hydrates, so the first frame always draws the narrow screen's choice.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
