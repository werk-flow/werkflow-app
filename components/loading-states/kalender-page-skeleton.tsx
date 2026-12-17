'use client';

import type { ReactElement } from 'react';

import {
  BOARD_FILTER_LABEL,
  BOARD_HORIZON_CLASS,
  BOARD_SEARCH_CLASS,
  BOARD_TOOLBAR_CLASS,
  BoardDensityLabel,
} from '@/components/kalender/board/board-parts';
import {
  CALENDAR_ACTIONS,
  CALENDAR_ENTRY_CLASS,
  CALENDAR_MEMBER_FILTER_CLASS,
  CALENDAR_PERIOD_CLASS,
  CALENDAR_REFRESH_CLASS,
  CALENDAR_STEP_CLASS,
  CALENDAR_SWITCH_CLASS,
  CALENDAR_SWITCH_LABELS,
  CALENDAR_SWITCHES_CLASS,
  CalendarColumn,
  CalendarFilterBand,
  CalendarFilterFrame,
  CalendarHeaderFrame,
  calendarViewLabels,
  MemberFilterLabel,
  TodayLabel,
} from '@/components/kalender/calendar-parts';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { PageShell } from '@/components/shared/page-shell';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { useHydrated } from '@/hooks/use-hydrated';
import { formatDateDisplay, todayButtonLabel } from '@/lib/calendar/header-labels';
import {
  calendarAnchorDate,
  firstCalendarView,
  type CalendarNavigationView,
} from '@/lib/calendar/navigation';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

/**
 * The calendar while it loads, in the view the caller's role opens with.
 * `embedded`: inside a page that owns the body, as the office's start page.
 */
export function KalenderPageSkeleton({ embedded = false }: { embedded?: boolean }): ReactElement {
  const { activeOrg } = useOrganization();
  const isAdminOrManager = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  const view = firstCalendarView(isAdminOrManager);
  return (
    <PageShell>
      <CalendarHeaderFrame
        navigation={<NavigationSkeleton view={view} />}
        actions={
          <>
            {isAdminOrManager && (
              <>
                <ButtonSkeleton variant="ghost" className="h-11 sm:h-9">
                  {CALENDAR_ACTIONS.dispatch}
                </ButtonSkeleton>
                <ButtonSkeleton variant="ghost" className="h-11 sm:h-9">
                  {CALENDAR_ACTIONS.parkplatz}
                </ButtonSkeleton>
              </>
            )}
            <ButtonSkeleton className={CALENDAR_ENTRY_CLASS}>
              {isAdminOrManager ? CALENDAR_ACTIONS.entry : CALENDAR_ACTIONS.ownTime}
            </ButtonSkeleton>
          </>
        }
      />
      <CalendarFilterBand>
        <FilterSkeleton isAdminOrManager={isAdminOrManager} />
      </CalendarFilterBand>
      <CalendarColumn embedded={embedded}>
        <div className="flex-1 overflow-hidden">
          <KalenderContentSkeleton view={view} isAdminOrManager={isAdminOrManager} />
        </div>
      </CalendarColumn>
    </PageShell>
  );
}

/** A day with long names, for the server's render, which knows no date. */
const LONG_DATE = '2026-12-16';

/** The arrows and the period, as wide as today's: the period's words decide where the header wraps. */
function NavigationSkeleton({ view }: { view: CalendarNavigationView }): ReactElement {
  const date = calendarAnchorDate(useHydrated() ? getBusinessTodayIso() : LONG_DATE);
  return (
    <>
      <Skeleton className={CALENDAR_STEP_CLASS} />
      <Skeleton className={CALENDAR_STEP_CLASS} />
      <Skeleton className={CALENDAR_REFRESH_CLASS} />
      <Skeleton className={CALENDAR_PERIOD_CLASS.full}>
        <span className="invisible">{formatDateDisplay(date, view, 1)}</span>
      </Skeleton>
      <Skeleton className={CALENDAR_PERIOD_CLASS.compact}>
        <span className="invisible">{formatDateDisplay(date, view, 1, true)}</span>
      </Skeleton>
      <ButtonSkeleton variant="ghost" size="sm" className="h-11 sm:h-8">
        <TodayLabel label={todayButtonLabel(view, 1)} />
      </ButtonSkeleton>
    </>
  );
}

function FilterSkeleton({ isAdminOrManager }: { isAdminOrManager: boolean }): ReactElement {
  return (
    <CalendarFilterFrame
      toolbar={
        isAdminOrManager && (
          // The phone's list has no board to set up.
          <div className={cn(BOARD_TOOLBAR_CLASS, 'hidden sm:flex')}>
            <Skeleton className={BOARD_HORIZON_CLASS} />
            <Skeleton className={cn('h-9', BOARD_SEARCH_CLASS)} />
            <ButtonSkeleton variant="outline" size="sm" className="h-9">
              {BOARD_FILTER_LABEL}
            </ButtonSkeleton>
            <ButtonSkeleton variant="outline" size="sm" className="h-9">
              <BoardDensityLabel compact={false} />
            </ButtonSkeleton>
            <Skeleton className="h-9 w-8" />
          </div>
        )
      }
    >
      <TabStripSkeleton
        labels={calendarViewLabels(isAdminOrManager).map(({ label }) => label)}
        className="h-11 p-0 sm:h-9 sm:p-0.5"
      />
      <div className={CALENDAR_SWITCHES_CLASS}>
        {Object.values(CALENDAR_SWITCH_LABELS).map((label) => (
          <div key={label} className={CALENDAR_SWITCH_CLASS}>
            <Skeleton className="size-4" />
            <Skeleton>
              <span className="invisible">{label}</span>
            </Skeleton>
          </div>
        ))}
      </div>
      {isAdminOrManager && (
        <ButtonSkeleton variant="outline" size="sm" className={CALENDAR_MEMBER_FILTER_CLASS}>
          <MemberFilterLabel count={10} />
        </ButtonSkeleton>
      )}
    </CalendarFilterFrame>
  );
}
