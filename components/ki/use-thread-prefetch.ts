'use client';

import { useRef } from 'react';

/**
 * Reads the bounded window of each thread the list shows before it is
 * opened (brief non-negotiable 2, werk-flow/werkflow-planning#537): the
 * visible ones in list order, a hovered or focused one first, one read at a
 * time. A thread the page already holds is not read again; opening it shows
 * what was read, marked unconfirmed, and reads it again (`reopen`).
 */
export function useThreadPrefetch(
  known: (threadId: string) => boolean,
  read: (threadId: string) => Promise<unknown>,
): { onVisible: (threadId: string) => void; onIntent: (threadId: string) => void } {
  'use memo';
  const queue = useRef<string[]>([]);
  const reading = useRef<string | null>(null);
  const pump = async (): Promise<void> => {
    if (reading.current !== null) return;
    for (let next = queue.current.shift(); next !== undefined; next = queue.current.shift()) {
      if (known(next)) continue;
      reading.current = next;
      await read(next);
      reading.current = null;
    }
  };
  const want = (threadId: string, first: boolean): void => {
    if (known(threadId) || reading.current === threadId) return;
    if (!first && queue.current.includes(threadId)) return;
    const rest = queue.current.filter((id) => id !== threadId);
    queue.current = first ? [threadId, ...rest] : [...rest, threadId];
    void pump();
  };
  return { onVisible: (threadId) => want(threadId, false), onIntent: (threadId) => want(threadId, true) };
}
