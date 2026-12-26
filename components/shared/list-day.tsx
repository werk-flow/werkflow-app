import type { ReactNode } from 'react';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The on-call read starts independently, even while the other three parts load. */
export function ListDay({ children, onCall }: { children: ReactNode; onCall: ReactNode }) {
  return (
    <div className="@container/detail mx-auto" style={{ maxWidth: 'calc(var(--spacing) * 410)' }}>
      <div
        className="grid grid-cols-1 items-start @4xl/detail:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @7xl/detail:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)]"
        style={{
          gridTemplateRows: 'auto auto 1fr',
          columnGap: 'clamp(calc(var(--spacing) * 9), 3cqw, calc(var(--spacing) * 10))',
        }}
      >
        {children}
        <div className="min-w-0 border-t pt-2">{onCall}</div>
      </div>
    </div>
  );
}

/** Now spans the left column. At full width the schedule gets its own column too. */
export function ListDayParts({
  now,
  schedule,
  personal,
}: {
  now: ReactNode;
  schedule: ReactNode;
  personal: ReactNode;
}) {
  return (
    <>
      <div className="flex min-w-0 flex-col gap-6 pb-6 md:gap-7.5 @4xl/detail:row-span-3">{now}</div>
      <div className="min-w-0 pb-6 md:pb-7.5 @7xl/detail:row-span-3">{schedule}</div>
      <div className="min-w-0">{personal}</div>
    </>
  );
}

// These props go straight on a registry Button link. ListRow here would split the shell's
// shared chunks and add a script to every field cold start (lab.field.cold-start).
const ROW = 'flex items-center gap-3 py-3';
export const DAY_TIME_TRACK = { width: 'calc(var(--spacing) * 18)' };

export function dayRowClass(current: boolean) {
  return cn(
    ROW,
    'w-full px-3 text-left',
    current && statusMarkColor('currentVisit', 'running'),
    'text-foreground',
  );
}

export function ListDayRowSkeleton() {
  return (
    <div className={cn(ROW, 'border-b last:border-b-0')} aria-hidden="true">
      <div className="shrink-0 space-y-1 py-0.5" style={DAY_TIME_TRACK}>
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-3 w-14" />
      </div>
      <div className="min-w-0 flex-1 space-y-1 py-0.5">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-full" />
      </div>
      <Skeleton className="h-5 w-16" />
    </div>
  );
}
