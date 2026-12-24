'use client';

import { ErrorText } from '@/components/ui/error-text';
import { ClockActionList } from '@/components/clock-action-list';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { getTargetSourceHint } from '@/lib/personnel/targets';
import { useWeeklyTimeData } from '@/hooks/use-weekly-time-data';
import { useClockState } from '@/components/clock-state-context';
import { ProvisionalTimeSummary } from './provisional-time-summary';
import { VacationSection } from './vacation-section';
import { SicknessSection } from './sickness-section';
import type { ZeiterfassungOverview } from '@/lib/time-tracking/types';
import { useZeiterfassungLiveTime } from './use-zeiterfassung-dashboard-live-time';
import { ZeiterfassungDashboardHero } from './zeiterfassung-dashboard-hero';
import { OverviewColumns, OverviewPart } from './zeiterfassung-dashboard-layout';
import { ZeiterfassungDashboardWeek } from './zeiterfassung-dashboard-week';
import { computeZeiterfassungLiveTotals } from '@/lib/time-tracking/live-totals';

interface ZeiterfassungDashboardProps {
  organizationId: string;
  userId: string;
  /** Null when a server read of the day or the week failed: only those two parts then show the failure. */
  initialOverview: ZeiterfassungOverview | null;
}

export function ZeiterfassungDashboard({
  organizationId,
  userId,
  initialOverview,
}: ZeiterfassungDashboardProps) {
  const { statusError } = useClockState();
  return (
    <OverviewColumns
      main={
        <>
          {/* The day and the week share one read and one tick, so they are siblings and the layout puts
              the clock's actions between them. The other parts then stay mounted when a retry succeeds. */}
          {initialOverview ? (
            <OwnTime organizationId={organizationId} userId={userId} initialOverview={initialOverview} />
          ) : (
            <OverviewPart place="start">
              <RegionLoadError title="Deine Arbeitszeit konnte nicht geladen werden" />
            </OverviewPart>
          )}
          <OverviewPart>
            {/* The same list the clock button's sheet renders. No `Section`: its empty, failed and action
                parts would load with the task list, which prefetches this page (lab.admin.tasks-open). */}
            <section aria-label="Schnellzugriff">
              <SectionTitle as="h2" className="mb-2.5 text-foreground">
                Schnellzugriff
              </SectionTitle>
              <ClockActionList organizationId={organizationId} />
            </section>
            <ErrorText className="mt-3">{statusError}</ErrorText>
          </OverviewPart>
        </>
      }
      aside={
        <>
          <OverviewPart place="start">
            <ProvisionalTimeSummary organizationId={organizationId} userId={userId} />
          </OverviewPart>
          <OverviewPart>
            <VacationSection />
          </OverviewPart>
          <OverviewPart>
            <SicknessSection />
          </OverviewPart>
        </>
      }
    />
  );
}

/** The person's day and week, which run with the clock. */
function OwnTime({
  organizationId,
  userId,
  initialOverview,
}: Omit<ZeiterfassungDashboardProps, 'initialOverview'> & { initialOverview: ZeiterfassungOverview }) {
  const { state } = useClockState();
  const effectiveState =
    state && state.organizationId === organizationId ? state : initialOverview.clockState;

  const week = useWeeklyTimeData({
    organizationId,
    userId,
    // The server's rule with its versions: past days resolve against them, and
    // today's bar takes the live rule of the clock state.
    breakPolicy: initialOverview.breakPolicy,
    initialWeekData: initialOverview.weekData,
    initialTodayIndex: initialOverview.todayIndex,
    initialWeekLabel: initialOverview.weekLabel,
    initialWeekTargets: initialOverview.weekTargets,
  });

  const { liveTime, liveTotalMinutes, nowMs } = useZeiterfassungLiveTime(effectiveState);

  // Today's resolved target (P1-04): schedule → derived → labeled default.
  const todayTarget = week.weekTargets?.[week.todayIndex];
  const totals = computeZeiterfassungLiveTotals(
    effectiveState,
    liveTotalMinutes,
    todayTarget?.targetMinutes,
    nowMs,
  );

  return (
    <>
      <OverviewPart place="start">
        <ZeiterfassungDashboardHero
          effectiveState={effectiveState}
          liveTime={liveTime}
          liveTotalMinutes={liveTotalMinutes}
          nowMs={nowMs}
          todayTarget={todayTarget}
          todayTargetHint={todayTarget ? getTargetSourceHint(todayTarget) : null}
          targetsStale={week.targetsStale}
          onRetryTargets={week.refetch}
          totals={totals}
        />
      </OverviewPart>
      <OverviewPart place="end">
        <ZeiterfassungDashboardWeek
          week={week}
          liveToday={{ presenceMinutes: liveTotalMinutes, breakdown: totals.breakdown }}
        />
      </OverviewPart>
    </>
  );
}
