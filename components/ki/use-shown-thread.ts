'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { kiThreadHref } from '@/lib/ai/thread-types';

// The thread on the chat page's screen and its address (moved out of use-ki-chat.ts unchanged).

/** `ownsAddress`: the chat page's; a panel on another page leaves that page's address and history alone. */
export function useShownThread(
  initialThreadId: string | null,
  reopen: (id: string) => void,
  ownsAddress: boolean,
) {
  const [threadId, setThreadId] = useState(initialThreadId);
  const shownRef = useRef(initialThreadId);
  /** Puts a thread on screen without reading it: a new one that is being created. */
  const showOnly = useCallback((id: string | null) => {
    shownRef.current = id;
    setThreadId(id);
  }, []);
  const show = useCallback(
    (id: string | null) => {
      showOnly(id);
      if (id) reopen(id);
    },
    [showOnly, reopen],
  );
  // A thread the server did not open (another organization's, after a switch) leaves the address.
  useEffect(() => {
    if (ownsAddress && initialThreadId === null && new URLSearchParams(window.location.search).has('chat'))
      window.history.replaceState(null, '', kiThreadHref(null));
  }, [initialThreadId, ownsAddress]);
  useEffect(() => {
    if (!ownsAddress) return;
    const onPopState = (): void => show(new URLSearchParams(window.location.search).get('chat'));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [show, ownsAddress]);
  return { threadId, shownRef, show, showOnly };
}
