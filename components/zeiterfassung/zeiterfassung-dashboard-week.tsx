'use client';

import { StaleRegion } from '@/components/shared/stale-region';
import { WeekChart } from '@/components/shared/week-chart';
import type { useWeeklyTimeData } from '@/hooks/use-weekly-time-data';
import type { TimeBreakdown } from '@/lib/time-tracking/settings';

type ZeiterfassungDashboardWeekProps = {
  week: Pick<
    ReturnType<typeof useWeeklyTimeData>,
    'weekData' | 'weekTargets' | 'targetsStale' | 'todayIndex' | 'weekLabel' | 'isStale' | 'refetch'
  >;
  /** Today's split from the dashboard's live totals, which the day shows too. */
  liveToday: { presenceMinutes: number; breakdown: TimeBreakdown };
};

/**
 * The week's chart. A failed week read keeps the last week, and a failed targets read the last
 * targets; either marks the chart stale with a retry of the week's read.
 */
export function ZeiterfassungDashboardWeek({ week, liveToday }: ZeiterfassungDashboardWeekProps) {
  return (
    <StaleRegion
      stale={week.isStale || week.targetsStale}
      onRetry={week.refetch}
      // A failed week read keeps the region's own notice.
      {...(week.isStale
        ? {}
        : {
            notice:
              'Die Sollzeiten der Woche konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.',
          })}
    >
      <WeekChart
        weekData={week.weekData}
        todayIndex={week.todayIndex}
        liveToday={liveToday}
        weekLabel={week.weekLabel}
        weekTargets={week.weekTargets}
      />
    </StaleRegion>
  );
}
