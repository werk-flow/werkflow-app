'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import type { AiThreadSummary } from '@/lib/ai/thread-types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { cn } from '@/lib/utils';

export function kiThreadHref(threadId: string | null): string {
  return threadId ? `/ki?chat=${threadId}` : '/ki';
}

/** A plain press opens in place; one that asks for a new tab or window keeps the browser's default. */
function opensInPlace(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * The person's threads. A mouse opens one on pointer-down, a tap or a key on
 * click (brief non-negotiable 2): a touch that starts a scroll must not open a
 * thread. Each thread in view, and first the one the pointer moves over or the
 * keyboard focuses, reads its window ahead (use-thread-prefetch.ts).
 */
export function KiThreadList({
  threads,
  currentThreadId,
  hasMore,
  loadingMore,
  onOpen,
  onLoadMore,
  onVisible,
  onIntent,
}: {
  threads: readonly AiThreadSummary[];
  currentThreadId: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onOpen: (threadId: string) => void;
  onLoadMore: () => void;
  onVisible: (threadId: string) => void;
  onIntent: (threadId: string) => void;
}): React.JSX.Element {
  'use memo';
  const listRef = useRef<HTMLUListElement>(null);
  // The thread a pointer-down opened: its click that follows opens nothing more.
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const threadId = entry.target.getAttribute('data-thread-id');
        if (entry.isIntersecting && threadId) onVisible(threadId);
      }
    });
    for (const link of list.querySelectorAll('[data-thread-id]')) observer.observe(link);
    return () => observer.disconnect();
  }, [threads, onVisible]);
  if (threads.length === 0)
    return (
      <EmptyState size="compact" title="Noch keine Chats." description="Stell unten deine erste Frage." />
    );
  return (
    <nav aria-label="Chats" className="space-y-2">
      <ul ref={listRef} className="space-y-1">
        {threads.map((thread) => (
          <li key={thread.id}>
            <Link
              href={kiThreadHref(thread.id)}
              prefetch={false}
              data-thread-id={thread.id}
              aria-current={thread.id === currentThreadId ? 'page' : undefined}
              {...rowIntentPrefetch(() => onIntent(thread.id))}
              onPointerDown={(event) => {
                if (event.pointerType !== 'mouse' || !opensInPlace(event)) return;
                pressed.current = thread.id;
                onOpen(thread.id);
              }}
              onClick={(event) => {
                if (!opensInPlace(event)) return;
                event.preventDefault();
                // A key's click carries no press count; it always opens.
                if (event.detail === 0 || pressed.current !== thread.id) onOpen(thread.id);
                pressed.current = null;
              }}
              className={cn(
                'block truncate rounded-md px-3 py-1.5 text-sm transition-colors',
                thread.id === currentThreadId
                  ? 'bg-accent font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              {thread.title ?? 'Neuer Chat'}
            </Link>
          </li>
        ))}
      </ul>
      {hasMore && (
        <Button variant="link" pending={loadingMore} onClick={onLoadMore}>
          Ältere Chats laden
        </Button>
      )}
    </nav>
  );
}
