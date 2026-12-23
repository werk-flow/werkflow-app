'use client';

import { useEffect, useRef } from 'react';

import {
  ChatHistoryGroup,
  ChatHistoryItem,
  ChatHistoryLink,
  ChatHistoryList,
} from '@/components/shared/chat-page';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { answerChatOpenings, opensInPlace } from '@/lib/ai/chat-opening';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import {
  type AiThreadSummary,
  type AiThreadWindow,
  kiThreadHref,
  UNTITLED_THREAD,
} from '@/lib/ai/thread-types';
import { CHAT_GROUP_LABELS, groupChats } from '@/lib/ui/chat-history';
import type { useThreadList } from './use-ki-chat';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';

/**
 * Tells which listed threads are in view as they come and go, and drops them all when the list leaves.
 * `rows` names the rows drawn. The list is watched anew only when they change: a new minute or a finished
 * read draws the same rows, and starting over would drop a hovered thread's place at the front.
 */
function useThreadsInView(
  listRef: React.RefObject<HTMLUListElement | null>,
  rows: string,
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
  }, [listRef, rows, onVisible, onHidden]);
}

/** One thread of the list; `pressedRef` holds the thread a mouse's pointer-down already opened. */
function KiThreadRow({
  thread,
  label,
  current,
  pressedRef,
  onOpen,
  onIntent,
}: {
  thread: AiThreadSummary;
  label: string;
  current: boolean;
  pressedRef: React.RefObject<string | null>;
  onOpen: (threadId: string) => void;
  onIntent: (threadId: string) => void;
}): React.JSX.Element {
  'use memo';
  return (
    <ChatHistoryItem>
      <ChatHistoryLink
        href={kiThreadHref(thread.id)}
        title={thread.title ?? UNTITLED_THREAD}
        threadId={thread.id}
        when={{ label, dateTime: thread.updatedAt }}
        preview={thread.preview}
        waiting={thread.waiting.length > 0}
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
    </ChatHistoryItem>
  );
}

/**
 * The person's threads, grouped by their last activity on the desktop. A mouse
 * opens one on pointer-down, a tap or a key on click (brief non-negotiable 2):
 * a touch that starts a scroll must not open a thread. Each thread in view,
 * and first the one the pointer moves over or the keyboard focuses, reads its
 * window ahead (use-thread-prefetch.ts).
 */
export function KiThreadList({
  threads,
  currentThreadId,
  now,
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
  /** The instant the list groups by: the server's while the page hydrates, then the minute. */
  now: number;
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
  const groups = groupChats(threads, new Date(now));
  // With its group: a thread that moves to another one is drawn as a new row.
  const rows = groups.flatMap(({ group, chats }) => chats.map(({ chat }) => `${group}:${chat.id}`)).join(' ');
  useThreadsInView(listRef, rows, onVisible, onHidden);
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
        {groups.map(({ group, chats }) => (
          <ChatHistoryGroup key={group} label={CHAT_GROUP_LABELS[group]}>
            {chats.map(({ chat: thread, label }) => (
              <KiThreadRow
                key={thread.id}
                thread={thread}
                label={label}
                current={thread.id === currentThreadId}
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

/**
 * The open chat's heading: its title and when it began. The title is the listed chat's, else that of a
 * chat the page's search found and opened in place, which may lie beyond the history the list has read;
 * each found chat keeps its title, so Back to an earlier one shows it too. The start is the listed chat's,
 * else its first message's time once the window reaches it; none while neither knows it.
 */
export function useChatHeading(
  {
    list: { threads },
    found,
    remember,
  }: Pick<ReturnType<typeof useThreadList>, 'list' | 'found' | 'remember'>,
  threadId: string | null,
  window: AiThreadWindow | null | undefined,
  openThread: (id: string | null) => void,
): { title: string; began: string | null } {
  'use memo';
  useEffect(
    () =>
      answerChatOpenings((chat) => {
        remember(chat.id, chat.title);
        openThread(chat.id);
      }),
    [openThread, remember],
  );
  const listed = threads.find((thread) => thread.id === threadId);
  const opened = threadId === null ? undefined : found.get(threadId);
  // The window reaches the chat's first message once nothing older is left to read.
  const first =
    window?.hasOlder === false ? window.messages.find((entry) => entry.role === 'user') : undefined;
  return {
    title: listed?.title ?? opened?.title ?? AI_PRODUCT_NAME,
    began: listed?.createdAt ?? opened?.createdAt ?? (first?.role === 'user' ? (first.at ?? null) : null),
  };
}
