import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { ListContentFrame } from '@/components/shared/list-page-frame';
import { Badge } from '@/components/ui/badge';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import type { OnCallMember } from '@/lib/on-call/types';
import { phoneHref } from '@/lib/ui/contact-links';
import { cn } from '@/lib/utils';

// The arrangement of the Bereitschaft week, for the page and its loading view.

type WeekList = Omit<ComponentProps<typeof ListContentFrame>, 'tabs' | 'detail'>;

/** The history stands beside the rows only while it is open. */
export function WeekListFrame({ detail, ...list }: WeekList & { detail: ReactElement | null }) {
  return <ListContentFrame {...list} {...(detail && { detail })} />;
}

export function WeekSwitchFrame({ children }: { children: ReactNode }) {
  return (
    <nav aria-label="Woche wählen" className="flex flex-wrap items-center gap-2">
      {children}
    </nav>
  );
}

/** A tablet wraps the week row for „Übergeben“. Its place stays without a running shift, so no row below moves. */
export function HandoverPlace({ empty, children }: { empty: boolean; children: ReactNode }) {
  return <div className={cn('flex', empty && 'invisible')}>{children}</div>;
}

export const SHIFT_COUNT_SKELETON = <Skeleton className="h-5 w-24" />;
/** As wide as every week's dates, so a narrow row wraps alike while it loads. */
export const WEEK_RANGE_SKELETON = (
  <Skeleton className="text-sm font-medium tabular-nums">
    <span className="invisible">00.00.0000 – 00.00.0000</span>
  </Skeleton>
);

export function ShiftRowFrame({
  id,
  selected,
  span,
  badges,
  members,
  note,
  actions,
}: {
  id?: string;
  selected?: boolean;
  span: ReactNode;
  badges: ReactNode;
  members: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <ListRow
      variant="result"
      rowId={id}
      skeleton={!id}
      aria-current={selected || undefined}
      className={cn('flex flex-col gap-3 text-sm wrap-anywhere md:flex-row md:px-3', selected && 'bg-accent')}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          {span}
          <div className="flex min-w-0 flex-wrap items-center gap-2">{badges}</div>
        </div>
        {members}
        {note}
      </div>
      <div className="flex shrink-0 items-center gap-2 self-start">{actions}</div>
    </ListRow>
  );
}

/** A narrow row breaks the span after the dash. */
export function ShiftSpan({ start, end }: { start: string; end: string }) {
  return (
    <p className="tabular-nums">
      <span className="inline-block">{start} –</span> <span className="inline-block">{end}</span>
    </p>
  );
}

export function ShiftArea({ children }: { children: string }) {
  return (
    <Badge variant="outline" className="max-w-full whitespace-normal">
      {children}
    </Badge>
  );
}

/** Each number stays with its name, and moves below it whole when the line is too short for both. */
export function ShiftMembers({ members }: { members: readonly OnCallMember[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {members.map(({ employeeRecordId, name, phone }) => (
        <li key={employeeRecordId} className="flex flex-wrap gap-x-2">
          {name}
          {phone && (
            <a
              className={cn(
                'rounded-sm text-primary-text tabular-nums hover:underline focus-control',
                PRESS_FEEDBACK_CLASS,
              )}
              href={phoneHref(phone)}
            >
              {phone}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

export function HistoryPaneActions({ children }: { children: ReactNode }) {
  return <div className="ml-auto">{children}</div>;
}

function lineSkeleton(width: string) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={cn('h-3 max-w-full', width)} />
    </div>
  );
}

export function ShiftRowSkeleton() {
  return (
    <ShiftRowFrame
      span={
        <div className="flex flex-wrap gap-x-1">
          {lineSkeleton('w-44')}
          {lineSkeleton('w-44')}
        </div>
      }
      badges={<Skeleton className="h-5.5 w-21" />}
      members={lineSkeleton('w-48')}
      note={lineSkeleton('w-40')}
      actions={
        <>
          <Skeleton className="h-11 w-24 md:h-7.5" />
          <IconButtonSkeleton />
        </>
      }
    />
  );
}
