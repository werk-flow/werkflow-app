import type { ReactElement } from 'react';

import { ListDayParts, ListDayRowSkeleton } from '@/components/shared/list-day';
import { PAGE_TITLE_CLASS } from '@/components/shared/page-title';
import { buttonSkeleton } from '@/components/ui/button-skeleton';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type StartSectionKind = 'clock' | 'einsaetze' | 'tasks';

export function startHeadingClass(kind: StartSectionKind) {
  return cn('flex flex-wrap items-center gap-x-2.5', kind === 'clock' ? 'mb-3' : 'mb-2.5');
}

export const GREETING_CLASS = cn(PAGE_TITLE_CLASS, 'text-greeting');
export const CALENDAR_LABEL = 'Kalender';

export const CLOCK_LINK = {
  variant: 'outline',
  size: 'choice',
  className: 'w-full justify-between gap-3 rounded-lg bg-card px-3 py-2 font-normal sm:py-2.5',
} as const;

export const TASK_LINK = {
  variant: 'link',
  size: 'list-action',
  className: 'w-full justify-between gap-3 px-0 text-sm',
} as const;

/** Three Einsätze while the phone reads its day. */
export function EinsaetzeSkeleton(): ReactElement {
  return (
    <div data-testid="worker-start-einsaetze-loading">
      <ListDayRowSkeleton />
      <ListDayRowSkeleton />
      <ListDayRowSkeleton />
    </div>
  );
}

/** The route already has a desktop title. Reserve only the date beneath it in each column. */
export function GreetingSkeleton({ route = false }: { route?: boolean }) {
  return (
    <div className="mb-6" aria-hidden="true">
      <Skeleton className={cn(GREETING_CLASS, 'h-lh w-52', route && 'md:hidden')} />
      <Skeleton className={cn('mt-1 h-5 w-36', route && 'md:hidden')} />
    </div>
  );
}

function SectionSkeleton({
  kind,
  children,
}: {
  kind: StartSectionKind;
  children: ReactElement;
}): ReactElement {
  return (
    <div>
      <div className={startHeadingClass(kind)}>
        <Skeleton className="h-5 w-24" />
        {kind !== 'clock' && <Skeleton className="h-5 w-12" />}
        {kind === 'einsaetze' &&
          buttonSkeleton({
            size: 'sm',
            variant: 'ghost',
            className: 'ml-auto',
            children: (
              <>
                <span className="size-4" />
                {CALENDAR_LABEL}
              </>
            ),
          })}
      </div>
      {children}
    </div>
  );
}

// On phones both the status and the hours can wrap. Keep four lines and their gap even while loading.
export const CLOCK_LINES_CLASS = 'flex min-h-17 flex-col justify-center gap-1 sm:min-h-0';

export function ClockPlaceholder() {
  return (
    <div className={cn(CLOCK_LINES_CLASS, 'w-full')}>
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-5 w-40" />
    </div>
  );
}

export function SchedulePlaceholder() {
  return (
    <SectionSkeleton kind="einsaetze">
      <EinsaetzeSkeleton />
    </SectionSkeleton>
  );
}

function TasksPlaceholder() {
  return (
    <SectionSkeleton kind="tasks">
      <div className="border-t">
        <div className={cn(buttonVariants(TASK_LINK))}>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="size-4" />
        </div>
      </div>
    </SectionSkeleton>
  );
}

/** Only a confirmed assignment adds a current visit beneath the clock. */
export function WorkerStartSkeleton(): ReactElement {
  return (
    <div className="contents" aria-hidden="true">
      <ListDayParts
        now={
          <div>
            <GreetingSkeleton route />
            <SectionSkeleton kind="clock">
              <div className={cn(buttonVariants(CLOCK_LINK))}>
                <ClockPlaceholder />
              </div>
            </SectionSkeleton>
          </div>
        }
        schedule={
          <div className="@4xl:pt-6">
            <SchedulePlaceholder />
          </div>
        }
        personal={
          <div className="@7xl:pt-6">
            <TasksPlaceholder />
          </div>
        }
      />
    </div>
  );
}
