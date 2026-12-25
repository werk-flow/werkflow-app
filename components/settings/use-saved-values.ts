'use client';

import { useState } from 'react';

/**
 * What a settings form holds for the saved values it shows. `saved` names those values: once they change, the
 * form starts anew from them, and an answer about the ones before changes nothing.
 */
export function useSavedValues<T extends object>(saved: string, start: () => T) {
  const [held, setHeld] = useState(() => ({ saved, values: start() }));
  if (held.saved !== saved) setHeld({ saved, values: start() });
  const change = (part: Partial<T>) =>
    setHeld((current) =>
      current.saved === saved ? { saved, values: { ...current.values, ...part } } : current,
    );
  return { values: held.values, change };
}
