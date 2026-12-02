'use client';

import { useEffect, useRef } from 'react';

/**
 * Reads the bounded window of each thread the list shows before it is
 * opened (brief non-negotiable 2, werk-flow/werkflow-planning#537): the
 * visible ones in list order, a hovered or focused one first, one read at a
 * time. A thread the page already holds, opened ones included, or one that
 * left every list's view, is not read; opening one shows what was read,
 * marked unconfirmed, and reads it again (`reopen`).
 */
export function useThreadPrefetch(
  known: (threadId: string) => boolean,
  read: (threadId: string) => Promise<unknown>,
): {
  onVisible: (threadId: string) => void;
  onIntent: (threadId: string) => void;
  onHidden: (threadId: string) => void;
} {
  'use memo';
  const queue = useRef<string[]>([]);
  const reading = useRef<string | null>(null);
  // How many lists show each thread: while a phone turns, both lists may see it for a moment.
  const shown = useRef(new Map<string, number>());
  // The page's latest answers: a thread queued earlier and opened since is not read again.
  const page = useRef({ known, read });
  useEffect(() => {
    page.current = { known, read };
  });
  const pump = async (): Promise<void> => {
    if (reading.current !== null) return;
    for (let next = queue.current.shift(); next !== undefined; next = queue.current.shift()) {
      if (page.current.known(next)) continue;
      reading.current = next;
      await page.current.read(next);
      reading.current = null;
    }
  };
  const want = (threadId: string, first: boolean): void => {
    if (page.current.known(threadId) || reading.current === threadId) return;
    if (!first && queue.current.includes(threadId)) return;
    const rest = queue.current.filter((id) => id !== threadId);
    queue.current = first ? [threadId, ...rest] : [...rest, threadId];
    void pump();
  };
  return {
    onVisible: (threadId) => {
      shown.current.set(threadId, (shown.current.get(threadId) ?? 0) + 1);
      want(threadId, false);
    },
    onIntent: (threadId) => want(threadId, true),
    onHidden: (threadId) => {
      const lists = (shown.current.get(threadId) ?? 1) - 1;
      if (lists > 0) return void shown.current.set(threadId, lists);
      shown.current.delete(threadId);
      queue.current = queue.current.filter((id) => id !== threadId);
    },
  };
}
