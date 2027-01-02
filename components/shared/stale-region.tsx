'use client';

import { createContext, useContext, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { useRetryFocus } from '@/components/ui/retry-focus';
import { useServerAction } from '@/hooks/use-server-action';
import { cn } from '@/lib/utils';

export const DEFAULT_STALE_NOTICE =
  'Diese Angaben konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';

/** Whether a region around this one is outdated and already faded. */
const Faded = createContext(false);

/** As wide as `.record-body`, which also brings a page's bottom padding. */
const RECORD_WIDTH = { maxWidth: 'calc(var(--spacing) * 420)' };

/**
 * The stale state of a live view (freshness contract rule 5,
 * docs/technical/realtime-and-caching.md): after a failed read the view keeps
 * its last data and `isStale` turns true. While stale, this region names the
 * data as possibly outdated, offers the retry and makes its content inert, so
 * no action runs on data the app knows may be out of date. While current, it
 * renders two plain blocks around the content, so the screen looks the same.
 * `data-stale` marks the region for tests, `data-slot="stale-notice"` its notice for the focus of a dialog that
 * closes over it (components/ui/return-focus.ts); `aria-busy` stays off because the
 * region is not loading.
 */
export function StaleRegion({
  stale,
  onRetry,
  retryPending = false,
  notice = DEFAULT_STALE_NOTICE,
  fill = false,
  className,
  children,
}: {
  stale: boolean;
  /** The view's awaited read, usually `view.replace`: a person's retry never waits behind a stuck read. */
  onRetry: () => Promise<unknown>;
  /** The caller's own read is running. A route refresh needs it: `onRetry` cannot await one. */
  retryPending?: boolean;
  /** Null where the region before this one already shows the notice and the retry for both. */
  notice?: string | null;
  /** Layout of the content block, such as `space-y-3` when it holds several siblings. */
  className?: string;
  /** The region is the whole record: it scrolls below the notice, which keeps the page's gutter. */
  fill?: boolean;
  children: ReactNode;
}): ReactElement {
  const retry = useServerAction(async () => {
    await onRetry();
  });
  const pending = retry.isPending || retryPending;
  const faded = useContext(Faded);
  const { ref: noticeRef, onRetry: keepFocus } = useRetryFocus(pending);
  const box = stale && notice !== null && (
    <div
      ref={noticeRef}
      data-slot="stale-notice"
      role="status"
      className={cn(
        'mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-panel px-3 py-2 text-sm text-muted-foreground',
        // The phone's search and report float over the page's first line (components/sidebar/app-shell.tsx).
        fill && 'mr-(--shell-actions)',
      )}
    >
      <p className="min-w-0">{notice}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          keepFocus();
          void retry.run();
        }}
        disabled={pending}
        pending={pending}
        className="shrink-0"
      >
        Erneut versuchen
      </Button>
    </div>
  );
  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col' : undefined} data-stale={stale || undefined}>
      {fill && box ? (
        // The record below keeps the place of its scrollbar (`PageBody`), so the notice ends with it.
        <div className="overflow-hidden sm:[scrollbar-gutter:stable]">
          <div className="mx-auto px-4 pt-3 sm:px-6 md:px-8 2xl:px-10" style={RECORD_WIDTH}>
            {box}
          </div>
        </div>
      ) : (
        box
      )}
      <div
        data-slot={stale ? 'stale-content' : undefined}
        className={cn(className, fill && 'min-h-0 flex-1', stale && !faded && 'opacity-60')}
        inert={stale || undefined}
      >
        <Faded value={faded || stale}>{children}</Faded>
      </div>
    </div>
  );
}
