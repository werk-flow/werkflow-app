'use client';

import {
  lazy,
  Suspense,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import dynamic from 'next/dynamic';

import { useLiveAttentionOverview } from '@/components/aufgaben/use-aufgaben-overview';
import type { CalendarContainerProps } from '@/components/kalender/calendar-container';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { ListPaneFailure } from '@/components/shared/list-panes';
import { useOrganization } from '@/components/organization/organization-context';
import { useHydrated } from '@/hooks/use-hydrated';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { SectionError } from '@/components/ui/section-error';
import { logError } from '@/lib/logging';
import type { OfficeStartLayoutProps } from './office-start-layout';
import { useWeeklyFigures } from './use-weekly-figures';
import type { WeeklyFigures as WeeklyFiguresView } from './weekly-figures';
import { OfficeStartView } from './office-start-sections';
import { canAdminister } from '@/lib/org/can-administer';

// The calendar, the pane layout and the owner start load as their own chunks:
// the field worker's start page shares this route, every clock action's render
// sends its client references, and the field worker's phone prefetches its code
// on every cold start. Their skeletons come from the server as props, so no
// skeleton module joins this route's code either.

/**
 * A part whose code loads lazily renders only once the page hydrated; until
 * its code arrives, the server's skeleton holds its place. Rendered on the
 * server, its boundary would wait dehydrated for that code, and an update that
 * reached it first (the first Aufgaben answer) made React render it anew and
 * show the skeleton over the drawn calendar (werk-flow/werkflow-planning#685).
 */
function AfterHydration({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const hydrated = useHydrated();
  // The placeholder alone, then the boundary: placed as a boundary's children, React would keep it
  // hidden beside the fallback's copy while the code loads.
  return hydrated ? <Suspense fallback={fallback}>{children}</Suspense> : fallback;
}

/** A start page part whose code cannot load (a chunk a deployment removed, a dropped connection). */
function StartPartLoadError(): ReactElement {
  return (
    <ListPaneFailure>
      <SectionError
        title="Deine Startseite konnte nicht geladen werden"
        onRetry={() => window.location.reload()}
      />
    </ListPaneFailure>
  );
}

/** Imports one part of the office start; a failed load shows the failure with a reload. */
function startPart<Props extends object>(
  name: string,
  load: () => Promise<ComponentType<Props>>,
): ComponentType<Props> {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      logError(`OfficeStart: ${name} code failed to load`, error);
      return { default: StartPartLoadError };
    }
  });
}

const OfficeStartLayout = startPart<OfficeStartLayoutProps>('layout', () =>
  import('./office-start-parts').then((mod) => mod.OfficeStartLayout),
);
const StartCalendar = startPart<{ calendar: CalendarContainerProps }>('calendar', () =>
  import('./office-start-parts').then((mod) => mod.StartCalendar),
);
const WeeklyFigures = startPart<ComponentProps<typeof WeeklyFiguresView>>('figures', () =>
  import('./office-start-parts').then((mod) => mod.WeeklyFigures),
);
const OwnerStartView = dynamic(() => import('./owner-start').then((mod) => mod.OwnerStartView), {
  loading: () => <OfficeStartSkeleton />,
});

/**
 * The office's calendar on the start page, from the same read as `/kalender`,
 * inside the start page's body. `fallback` is the calendar's skeleton, which the
 * server sends.
 */
export function OfficeStartCalendar({
  calendar,
  fallback,
}: {
  calendar: CalendarContainerProps;
  fallback: ReactNode;
}) {
  return (
    <EmbeddedCalendarContext value>
      <AfterHydration fallback={fallback}>
        <StartCalendar calendar={calendar} />
      </AfterHydration>
    </EmbeddedCalendarContext>
  );
}

/**
 * The start page of Büro and Admin: the calendar, and beside it
 * „Bereitschaft jetzt“ as every role sees it, then what needs them now (the
 * Aufgaben sections without personnel approvals, each with its count and
 * first items). Between the two, Admin sees what needs the owner's decision,
 * from the same read, and above the calendar the company's figures of the week.
 * Tasks and figures read in the browser, because every clock action renders
 * the dashboard's server component again, and a changed record must not read
 * the calendar with them. `fallback` is the
 * page's skeleton while the layout's code loads.
 */
export function OfficeStart({
  calendar,
  figuresIcon,
  fallback,
}: {
  calendar: ReactNode;
  figuresIcon: ReactNode;
  fallback: ReactNode;
}) {
  const { activeOrg } = useOrganization();
  const isAdmin = activeOrg ? canAdminister(activeOrg.role) : false;
  const attention = useLiveAttentionOverview();
  const week = useWeeklyFigures(activeOrg, attention.data?.tasks ?? []);
  return (
    <AfterHydration fallback={fallback}>
      <OfficeStartLayout
        figures={week && <WeeklyFigures read={week} icon={figuresIcon} />}
        calendar={calendar}
        tasks={
          <>
            <OnCallNowCard />
            {isAdmin && <OwnerStartView attention={attention} />}
            <OfficeStartView attention={attention} />
          </>
        }
      />
    </AfterHydration>
  );
}
