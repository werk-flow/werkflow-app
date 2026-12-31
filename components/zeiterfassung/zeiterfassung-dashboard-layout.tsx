import type { ReactNode } from 'react';

import { DetailColumns } from '@/components/shared/detail-columns';
import { cn } from '@/lib/utils';

// The overview's places, shared by the page and its loading view.

// On the phone the columns dissolve, so the parts of both stand in one column in the order of `place`.
const COLUMN = 'contents auto-rows-min gap-6 @4xl/detail:grid';

/** The day and the week in the main column, absences beside them. A wide page puts the week beside the day. */
export function OverviewColumns({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <DetailColumns layout="main-and-aside">
      <div className={cn(COLUMN, '@7xl/detail:grid-cols-2')}>{main}</div>
      <div className={COLUMN}>{aside}</div>
    </DetailColumns>
  );
}

const PLACES = {
  /** Today and what changes it: before everything else. */
  start: 'order-first',
  /** The week: last, and on a wide page right after the day, in the column beside it. */
  end: 'order-last @7xl/detail:order-first',
} as const;

/** One part of the overview. A part that shows nothing takes no room. */
export function OverviewPart({ place, children }: { place?: keyof typeof PLACES; children: ReactNode }) {
  return <div className={cn('min-w-0 empty:hidden', place && PLACES[place])}>{children}</div>;
}

/**
 * The views under the area's tabs. The body's inset is made for a page without a second row of tabs, so
 * this row moves up into it.
 */
export function TimeViews({ children }: { children: ReactNode }) {
  return (
    <div data-pattern-region="results" className="-mt-3 flex min-w-0 flex-col gap-4">
      {children}
    </div>
  );
}

/**
 * The ring with its words: beside it where both fit, else under it. The ring's box keeps room around it for
 * the overtime ring; the margin takes most of it out of the distances, so they count from the ring itself.
 */
export function DayColumns({ ring, children }: { ring: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-6 gap-y-3">
      <div className="-my-1.5 shrink-0">{ring}</div>
      <div className="max-w-sm grow basis-64">{children}</div>
    </div>
  );
}
