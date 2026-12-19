'use client';

import { useEffect, useRef } from 'react';

import { ChatHistoryGroup, ChatHistoryLink, ChatHistoryList } from '@/components/shared/chat-page';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { type AiThreadSummary, kiThreadHref } from '@/lib/ai/thread-types';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { CHAT_GROUP_LABELS, groupChats } from '@/lib/ui/chat-history';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';

/** A plain press opens in place; one that asks for a new tab or window keeps the browser's default. */
function opensInPlace(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Tells which listed threads are in view as they come and go, and drops them all when the list leaves. */
function useThreadsInView(
  listRef: React.RefObject<HTMLUListElement | null>,
  threads: readonly AiThreadSummary[],
  onVisible: (threadId: string) => void,
  onHidden: (threadId: string) => void,
): void {
  'use memo';
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // Only what this list saw leaves: the phone's list, hidden on a computer, sees nothing.
    const seen = new Set<string>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const threadId = entry.target.getAttribute('data-thread-id');
        if (!threadId) continue;
        if (entry.isIntersecting) {
          seen.add(threadId);
          onVisible(threadId);
        } else if (seen.delete(threadId)) onHidden(threadId);
      }
    });
    for (const link of list.querySelectorAll('[data-thread-id]')) observer.observe(link);
    return () => {
      observer.disconnect();
      // A list that leaves the page, such as the phone's when a thread opens, reads none of its threads ahead.
      for (const threadId of seen) onHidden(threadId);
    };
  }, [listRef, threads, onVisible, onHidden]);
}

/** One thread of the list; `pressedRef` holds the thread a mouse's pointer-down already opened. */
function KiThreadRow({
  thread,
  label,
  current,
  currentWaiting,
  pressedRef,
  onOpen,
  onIntent,
}: {
  thread: AiThreadSummary;
  label: string;
  current: boolean;
  currentWaiting: boolean | null;
  pressedRef: React.RefObject<string | null>;
  onOpen: (threadId: string) => void;
  onIntent: (threadId: string) => void;
}): React.JSX.Element {
  'use memo';
  return (
    <li>
      <ChatHistoryLink
        href={kiThreadHref(thread.id)}
        title={thread.title ?? 'Neuer Chat'}
        threadId={thread.id}
        when={{ label, dateTime: thread.updatedAt }}
        preview={thread.preview}
        waiting={current ? (currentWaiting ?? thread.waiting) : thread.waiting}
        current={current}
        {...rowIntentPrefetch(() => onIntent(thread.id))}
        onPointerDown={(event) => {
          pressedRef.current = null;
          if (event.pointerType !== 'mouse' || !opensInPlace(event)) return;
          pressedRef.current = thread.id;
          onOpen(thread.id);
        }}
        onClick={(event) => {
          if (!opensInPlace(event)) return;
          event.preventDefault();
          // A key's click carries no press count; it always opens.
          if (event.detail === 0 || pressedRef.current !== thread.id) onOpen(thread.id);
          pressedRef.current = null;
        }}
      />
    </li>
  );
}

/**
 * The person's threads, grouped by their last activity on the desktop. A mouse
 * opens one on pointer-down, a tap or a key on click (brief non-negotiable 2):
 * a touch that starts a scroll must not open a thread. Each thread in view,
 * and first the one the pointer moves over or the keyboard focuses, reads its
 * window ahead (use-thread-prefetch.ts). The open thread's „Wartet auf dich“
 * follows its own rows once they are read, so a decided card clears it at once.
 */
export function KiThreadList({
  threads,
  currentThreadId,
  currentWaiting,
  renderedAt,
  hasMore,
  loadingMore,
  onOpen,
  onLoadMore,
  onVisible,
  onIntent,
  onHidden,
}: {
  threads: readonly AiThreadSummary[];
  currentThreadId: string | null;
  /** Whether a change waits in the open thread, by its rows; null until they are read. */
  currentWaiting: boolean | null;
  /** The server's instant of the page, so the hydrating render groups as the server did. */
  renderedAt: string;
  hasMore: boolean;
  loadingMore: boolean;
  onOpen: (threadId: string) => void;
  onLoadMore: () => void;
  onVisible: (threadId: string) => void;
  onIntent: (threadId: string) => void;
  onHidden: (threadId: string) => void;
}): React.JSX.Element {
  'use memo';
  const listRef = useRef<HTMLUListElement>(null);
  // The thread a pointer-down opened: its click that follows opens nothing more.
  const pressedRef = useRef<string | null>(null);
  const now = useMountedWallClockTick(60_000) ?? Date.parse(renderedAt);
  useThreadsInView(listRef, threads, onVisible, onHidden);
  if (threads.length === 0)
    return (
      <EmptyState
        className="py-3 md:px-3"
        title="Noch keine Chats"
        reason="Deine Chats erscheinen hier,"
        nextStep="sobald du unten etwas fragst."
      />
    );
  return (
    <nav aria-label="Chats" className="space-y-2">
      <ChatHistoryList ref={listRef}>
        {groupChats(threads, new Date(now)).map(({ group, chats }) => (
          <ChatHistoryGroup key={group} label={CHAT_GROUP_LABELS[group]}>
            {chats.map(({ chat: thread, label }) => (
              <KiThreadRow
                key={thread.id}
                thread={thread}
                label={label}
                current={thread.id === currentThreadId}
                currentWaiting={currentWaiting}
                pressedRef={pressedRef}
                onOpen={onOpen}
                onIntent={onIntent}
              />
            ))}
          </ChatHistoryGroup>
        ))}
      </ChatHistoryList>
      {hasMore && (
        <Button variant="link" pending={loadingMore} onClick={onLoadMore}>
          Ältere Chats laden
        </Button>
      )}
    </nav>
  );
}
