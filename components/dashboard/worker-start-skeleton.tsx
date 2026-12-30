import type { ReactElement, ReactNode } from 'react';

import { DAY_WIDTH, ListDayParts, ListDayRowSkeleton, PERSONAL_ICON } from '@/components/shared/list-day';
import { PageBody } from '@/components/shared/page-shell';
import { SectionTitle } from '@/components/shared/section-title';
import { PAGE_TITLE_CLASS } from '@/components/shared/page-title';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { greeting } from '@/lib/ui/greeting';
import { buttonSkeleton } from '@/components/ui/button-skeleton';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatBerlin } from '@/lib/utils';

export type StartSectionKind = 'clock' | 'einsaetze' | 'tasks';

export function startHeadingClass(kind: StartSectionKind) {
  return cn('flex flex-wrap items-center gap-x-2.5', kind === 'clock' ? 'mb-3' : 'mb-2.5');
}

const GREETING_CLASS = cn(PAGE_TITLE_CLASS, 'text-greeting leading-tight');
const DATE_CLASS = 'mt-1 text-action leading-normal';
export const CALENDAR_LABEL = 'Kalender';

export const CLOCK_LINK = {
  variant: 'outline',
  size: 'choice',
  className: 'w-full justify-between gap-3 rounded-lg bg-card px-3 py-2 font-normal sm:py-3',
} as const;

// The field shell sets a 44 px minimum on phone controls. Stretch the link across its whole row.
export const TASK_ROW = 'flex min-h-12';
export const TASK_CONTENT = 'flex w-full items-center gap-3';
export const TASK_LINK = {
  variant: 'link',
  size: 'list-action',
  className: 'w-full rounded-none border-t px-0 py-2.5 text-sm leading-normal',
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

/** Only the greeting follows the hour. The recorded time and saved day have their own refresh rules. */
function WorkerGreeting({ firstName }: { firstName: string | null }) {
  const instant = useMountedWallClockTick(60 * 60 * 1000);
  if (instant === null) {
    return (
      <>
        <Skeleton className={cn(GREETING_CLASS, 'h-lh w-52')} />
        <Skeleton className={cn(DATE_CLASS, 'h-lh w-36')} />
      </>
    );
  }
  const now = new Date(instant);
  const [weekday] = formatBerlin(now, 'longWeekdayDate').split(',');
  const date = formatBerlin(now, 'longDate').replace(/\s+\d{4}$/, '');
  return (
    <>
      <SectionTitle as="h2" className={cn(GREETING_CLASS, 'text-foreground wrap-anywhere')}>
        {/* Heute is a title. Drop just the sentence ending added by the shared greeting. */}
        {greeting(now, firstName).replace(/\.$/, '')}
      </SectionTitle>
      <p className={cn(DATE_CLASS, 'text-muted-foreground')}>
        {weekday}, {date}
      </p>
    </>
  );
}

/** The shell already knows the employee while the day is still loading. */
export function WorkerStartBody({ children, firstName }: { children: ReactNode; firstName: string | null }) {
  return (
    <PageBody className="pt-3.75 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
      <div className="mx-auto mb-5.5" style={DAY_WIDTH}>
        <WorkerGreeting firstName={firstName} />
      </div>
      <div data-pattern-region="results">{children}</div>
    </PageBody>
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

// Reserve two lines per row on phones, including while the clock is loading.
export function clockSummaryRows(status: ReactNode, hours: ReactNode) {
  const row = 'flex min-h-8 items-center sm:min-h-0';
  return (
    <div className="flex min-w-0 flex-col gap-y-1 text-action leading-4 sm:gap-y-2">
      <div className={row}>{status}</div>
      <div className={row}>{hours}</div>
    </div>
  );
}

export function ClockPlaceholder() {
  return clockSummaryRows(<Skeleton className="h-4 w-48" />, <Skeleton className="h-4 w-40" />);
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
      <div className={TASK_ROW}>
        <div className={cn(buttonVariants(TASK_LINK))}>
          <div className={TASK_CONTENT}>
            <Skeleton className={PERSONAL_ICON} />
            <Skeleton className="h-5 w-24" />
            <Skeleton className={cn(PERSONAL_ICON, 'ml-auto')} />
          </div>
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
          <SectionSkeleton kind="clock">
            <div className={cn(buttonVariants(CLOCK_LINK))}>
              <ClockPlaceholder />
            </div>
          </SectionSkeleton>
        }
        schedule={<SchedulePlaceholder />}
        personal={<TasksPlaceholder />}
      />
    </div>
  );
}
