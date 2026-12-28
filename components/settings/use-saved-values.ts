'use client';

import { useState } from 'react';

/**
 * What a settings form holds for the saved values it shows. `saved` names those values: once they change, the
 * form starts anew from them, and an answer about the ones before changes nothing.
 */
export function useSavedValues<T extends object>(saved: string, start: () => T) {
  const [held, setHeld] = useState(() => ({ saved, values: start() }));
  // A caller can reconcile the draft during this very render. It must see the reset before it queues a change.
  const values = held.saved === saved ? held.values : start();
  if (held.saved !== saved) setHeld({ saved, values });
  const change = (part: Partial<T>) =>
    setHeld((current) =>
      current.saved === saved ? { saved, values: { ...current.values, ...part } } : current,
    );
  return { values, change };
}

/**
 * A successful action can answer before the route refresh renders. Use its value for the read the user
 * submitted against. A different read wins, even if it restores the exact values from before the save.
 */
export function useConfirmedValue<T>(read: object, value: T) {
  const [confirmed, setConfirmed] = useState<{ read: object; value: T } | null>(null);
  if (confirmed && confirmed.read !== read) setConfirmed(null);
  const saved = confirmed?.read === read ? confirmed.value : value;
  const confirm = (submitted: T) => setConfirmed({ read, value: submitted });
  return { saved, confirm };
}
