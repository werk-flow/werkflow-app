import type { ReactElement, ReactNode } from 'react';
import { CalendarPlus, Filter, ParkingSquare, Send } from 'lucide-react';

import { PageBody } from '@/components/shared/page-shell';
import { PAGE_TITLE_CLASS } from '@/components/shared/page-title';
import { cn } from '@/lib/utils';

// The fixed parts of the calendar's header and filters. The calendar and its
// loading screen render the same ones, so a part that changes changes both.

/** The calendar's header: the title, the way through the dates and the actions. */
export function CalendarHeaderFrame({
  navigation,
  actions,
}: {
  navigation: ReactNode;
  actions: ReactNode;
}): ReactElement {
  return (
    <header
      data-page-header=""
      className="sticky top-0 z-10 grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 border-b bg-background px-4 pt-1 pb-2 sm:flex sm:flex-wrap sm:justify-between sm:gap-x-6 sm:gap-y-3 sm:px-6 sm:py-3"
    >
      <div className="contents sm:flex sm:min-w-0 sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
        <h1 className={PAGE_TITLE_CLASS}>Kalender</h1>
        <div className="order-last col-span-2 flex min-w-0 items-center justify-between gap-1 sm:order-none sm:flex-wrap sm:justify-start">
          {navigation}
        </div>
      </div>
      <div className="mr-(--shell-actions) flex items-center gap-1 sm:gap-2">{actions}</div>
    </header>
  );
}

/** An arrow or the refresh button in the header's date navigation. */
export const CALENDAR_STEP_CLASS = 'size-11 sm:size-8';
export const CALENDAR_REFRESH_CLASS = 'size-11 sm:ml-2 sm:size-8';
/** „Heute“, which says more from the tablet up. */
export const CALENDAR_TODAY_CLASS = 'h-11 text-muted-foreground sm:h-8';
/** The shown period: its full words from the tablet up, its short form on the phone. */
export const CALENDAR_PERIOD_CLASS = {
  full: 'hidden min-w-0 text-sm font-medium tabular-nums sm:mx-2 sm:inline',
  compact: 'min-w-0 text-center text-sm font-medium tabular-nums sm:hidden',
} as const;
/** A button in the header's action row. */
export const CALENDAR_ACTION_CLASS = 'h-11 gap-2 sm:h-9';
export const CALENDAR_ENTRY_CLASS = 'h-11 min-w-11 gap-2 sm:h-9';

export function TodayLabel({ label }: { label: string }): ReactElement {
  return (
    <>
      <span className="sm:hidden">Heute</span>
      <span className="hidden sm:inline">{label}</span>
    </>
  );
}

/** Icon and words of the header's buttons. */
export const CALENDAR_ACTIONS = {
  dispatch: (
    <>
      <Send className="size-4" aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">Einsätze</span>
    </>
  ),
  parkplatz: (
    <>
      <ParkingSquare className="size-4" aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">Parkplatz</span>
    </>
  ),
  entry: (
    <>
      <CalendarPlus className="size-4" />
      <span className="sr-only sm:not-sr-only">Kalendereintrag</span>
    </>
  ),
  /** An employee adds only own time here: the action says so (the office's dialog also plans and creates jobs). */
  ownTime: (
    <>
      <CalendarPlus className="size-4" />
      <span>Zeit nachtragen</span>
    </>
  ),
} as const;

/** The line under the header: the views and filters, then the active view's own toolbar on its own row. */
export function CalendarFilterFrame({
  children,
  toolbar,
}: {
  children: ReactNode;
  toolbar?: ReactNode;
}): ReactElement {
  return (
    // The tabs never give ground: the row wraps, and the active view's toolbar sits on its own row below.
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>
      {toolbar}
    </div>
  );
}

/** The band that holds the filters, between the header and the calendar. */
export function CalendarFilterBand({ children }: { children: ReactNode }): ReactElement {
  return <div className="border-b px-4 py-2 sm:px-6">{children}</div>;
}

/** The views with the words the caller's role reads. */
export function calendarViewLabels(isAdminOrManager: boolean) {
  return [
    { value: 'day', label: 'Tag' },
    { value: 'week', label: isAdminOrManager ? 'Plantafel' : 'Woche' },
    { value: 'month', label: 'Monat' },
  ] as const;
}

/** The two switches beside the views: what the calendar shows. */
export const CALENDAR_SWITCHES_CLASS = 'flex flex-wrap items-center gap-x-4 gap-y-2 text-sm';
export const CALENDAR_SWITCH_CLASS = 'flex min-h-11 items-center gap-2 sm:min-h-0';
export const CALENDAR_SWITCH_LABELS = { workingHours: 'Arbeitszeiten', jobs: 'Termine' } as const;

/** The manager's member filter, at the right end of the line. */
export const CALENDAR_MEMBER_FILTER_CLASS = 'ml-auto h-11 sm:h-9';

export function MemberFilterLabel({ count }: { count: number }): ReactElement {
  return (
    <>
      <Filter className="mr-2 size-4" aria-hidden="true" />
      Mitarbeiter ({count})
    </>
  );
}

/** The calendar's column: the page body on `/kalender`, a plain column inside a page that owns the body. */
export function CalendarColumn({
  embedded,
  children,
}: {
  embedded: boolean;
  children: ReactNode;
}): ReactElement {
  const className = 'flex min-w-0 flex-col overflow-hidden p-0 pb-0 sm:p-0 sm:pb-0';
  return embedded ? (
    <div className={cn('min-h-0 flex-1', className)}>{children}</div>
  ) : (
    <PageBody className={className}>{children}</PageBody>
  );
}
