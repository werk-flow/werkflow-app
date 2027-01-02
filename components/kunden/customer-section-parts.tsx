import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { StaleRegion } from '@/components/shared/stale-region';
import { RecordRow } from '@/components/shared/record-rows';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Content = { children: ReactNode };

/** The retry takes its own space above the record's scroll region. */
export function CustomerReadFrame({
  children,
  stale,
  onRetry,
}: Pick<ComponentProps<typeof StaleRegion>, 'children' | 'stale' | 'onRetry'>) {
  if (!children)
    return (
      <RecordPageFrame
        variant="standard"
        back={{ label: 'Kunden', href: '/kunden' }}
        fallback="Kunde"
        state={{ kind: 'failed', message: 'Der Kunde konnte nicht geladen werden' }}
      />
    );
  return (
    <div className="flex h-full flex-col *:contents">
      <StaleRegion stale={stale} onRetry={onRetry} className="min-h-0 flex-1">
        {children}
      </StaleRegion>
    </div>
  );
}

/** A record's feedback sits above the columns with its way back on the right. */
export function CustomerNotice({ children }: Content) {
  return (
    <div
      role="status"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4"
    >
      {children}
    </div>
  );
}

/** Offers, invoices and history have a full-width list followed by a left-aligned step. */
export function CustomerList({ children }: Content) {
  return <div className="grid justify-items-start gap-3">{children}</div>;
}

export function CustomerRows({ children }: Content) {
  return <div className="w-full divide-y border-y">{children}</div>;
}

export function TimelineRows({ children }: Content) {
  return (
    <ol className="w-full divide-y border-b" data-testid="customer-timeline">
      {children}
    </ol>
  );
}

/** A save marker stays beside the button or value it confirms. */
export function PendingAction({ children }: Content) {
  return <div className="flex items-center gap-2">{children}</div>;
}

/** A follow-up carries the same signs at the next step and in the list. */
export function ActivityTitle({ children }: Content) {
  return <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 wrap-anywhere">{children}</div>;
}

export function FollowUpRow({
  id,
  focused,
  overdue,
  children,
}: Content & { id: string; focused: boolean; overdue: boolean }) {
  return (
    <article
      className={cn('flex items-start gap-2 py-2.5', focused && 'bg-accent')}
      data-follow-up-id={id}
      data-overdue={overdue ? 'true' : 'false'}
    >
      {children}
    </article>
  );
}

export function ActivityDetails({
  children,
  active,
  historic,
}: Content & { active?: boolean; historic?: boolean }) {
  return (
    <div
      className={cn(
        'grid gap-0.5 text-muted-foreground',
        active ? 'min-w-0 flex-1 text-action wrap-anywhere' : historic ? 'py-2' : 'mt-0.5',
      )}
    >
      {children}
    </div>
  );
}
export function ActivityButtons({ children }: Content) {
  return <div className="-my-1 flex shrink-0 text-muted-foreground">{children}</div>;
}
export function ActivityLinks({ children }: Content) {
  return <div className="flex flex-wrap gap-x-4">{children}</div>;
}

// Requests only appear when open, so leave their heading unnamed until the read settles.
export const REQUESTS = (
  <div className="grid gap-2.5">
    <Skeleton className="h-5 w-32" />
    <div className="border-y">
      <RecordRow loading kind="dated" date="" title="" status={<span className="h-5 w-16" />} />
    </div>
  </div>
);

/** An offer's and an invoice's row. */
export const FILE_ROW = (
  <div className="border-y">
    <RecordRow loading kind="file" icon="offer" title="" status={<span className="h-[22px] w-16" />} />
  </div>
);

export const loadingHistory = (labels: string[]) => (
  <div className="grid gap-4">
    <TabStripSkeleton labels={labels} />
    <div className="divide-y border-b">
      {[0, 1, 2, 3].map((row) => (
        <RecordRow key={row} loading kind="history" date="">
          {null}
        </RecordRow>
      ))}
    </div>
  </div>
);
