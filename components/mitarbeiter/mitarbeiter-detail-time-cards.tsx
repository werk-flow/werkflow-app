'use client';

import { Clock, BarChart3 } from 'lucide-react';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';

import { EmptyState } from '@/components/ui/empty-state';
import { TimeRing, TimeFacts } from '@/components/shared/time-ring';
import { RecordNextStep } from '@/components/shared/record-groups';
import { MemberDay, MemberDayLoading } from './mitarbeiter-detail-time-layout';
import { ATTENDANCE } from './mitarbeiter-detail-labels';
import { Skeleton } from '@/components/ui/skeleton';
import { figureClass } from '@/components/ui/figure';
import { SectionError } from '@/components/ui/section-error';
import { StatusBadge } from './status-badge';
import { EmbeddedWeekChartSkeleton, WeekChart } from '@/components/shared/week-chart';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { getNoTargetReason } from '@/lib/personnel/targets';
import { recentTimeLabel } from '@/lib/ui/recent-time-label';
import { formatBerlinTime } from '@/lib/utils';
import type { MitarbeiterDetailLiveTime } from './use-mitarbeiter-detail-live-time';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';

function NoWeekData() {
  return (
    <EmptyState
      size="compact"
      title="Keine Daten für diese Woche"
      reason="In dieser Woche ist keine Zeit erfasst."
      nextStep="Gestempelte Zeiten erscheinen hier sofort."
    />
  );
}

type MitarbeiterDetailTimeCardsProps = {
  liveTime: MitarbeiterDetailLiveTime;
};

export function MitarbeiterDetailTimeCards({ liveTime }: MitarbeiterDetailTimeCardsProps) {
  const { status, statusError, statusStale, refetchStatus, statusLoading } = liveTime;
  const failed = statusError && !statusStale;
  return (
    <>
      <RecordNextStep
        step={{
          title: 'Aktueller Status',
          detail: failed ? (
            <SectionError
              title="Der aktuelle Status konnte nicht geladen werden"
              onRetry={() => void refetchStatus()}
            />
          ) : (
            <StaleRegion
              stale={statusStale}
              onRetry={refetchStatus}
              className="flex flex-wrap items-center gap-1.5"
            >
              <Clock className="hidden size-4 sm:block" />
              {statusLoading && !status ? (
                <Skeleton className="h-5.5 w-28" />
              ) : (
                <>
                  <StatusBadge
                    status={status?.status}
                    isClockedIn={status?.isClockedIn ?? false}
                    isPending={status?.isPending ?? false}
                  />

                  {status?.isClockedIn && status.clockInTime && (
                    <p className="text-xs text-muted-foreground">
                      Eingestempelt seit{' '}
                      <span className="font-medium text-foreground">
                        {formatBerlinLocalDate(status.clockInTime) < formatBerlinLocalDate(liveTime.now)
                          ? recentTimeLabel(status.clockInTime, liveTime.now)
                          : formatBerlinTime(status.clockInTime)}{' '}
                        Uhr
                      </span>
                    </p>
                  )}
                </>
              )}
            </StaleRegion>
          ),
        }}
      />
      {!failed && (
        <StaleRegion stale={statusStale} notice={null} onRetry={refetchStatus}>
          {statusLoading && !status ? (
            <MemberDayLoading />
          ) : (
            <MitarbeiterDetailDailyProgress liveTime={liveTime} />
          )}
        </StaleRegion>
      )}
      <MitarbeiterDetailWeekCard liveTime={liveTime} />
    </>
  );
}

/** The week's attendance and hours, or the failure of its read with a retry. */
function MitarbeiterDetailWeekCard({ liveTime }: MitarbeiterDetailTimeCardsProps) {
  const { weekData, weekStale, weekError, refetchWeek, weekTargets, todayIndex, weekLabel } = liveTime;
  const { liveTotalMinutes, memberBreakdown } = liveTime;

  return (
    <section>
      <SectionTitle as="h2" className="mb-2.5 text-foreground">
        <BarChart3 className="size-4" />
        {ATTENDANCE}
      </SectionTitle>
      {weekError && !weekStale ? (
        <SectionError
          title="Die Stunden dieser Woche konnten nicht geladen werden"
          onRetry={() => void refetchWeek()}
        />
      ) : liveTime.weekLoading && !weekData.length ? (
        <EmbeddedWeekChartSkeleton />
      ) : weekData.length > 0 ? (
        <StaleRegion stale={weekStale} onRetry={refetchWeek}>
          <WeekChart
            embedded
            weekData={weekData}
            todayIndex={todayIndex}
            liveToday={{ presenceMinutes: liveTotalMinutes, breakdown: memberBreakdown }}
            weekLabel={weekLabel}
            weekTargets={weekTargets}
          />
        </StaleRegion>
      ) : (
        <NoWeekData />
      )}
    </section>
  );
}

/**
 * Today's progress against the resolved target. An unknown target is never
 * measured against 8h: while the week loads it shows the worked time only, and
 * a failed target read offers a retry. A failed target refresh keeps the
 * last-known target, marked stale. A failed or stale week is the week card's
 * one failure surface.
 */
function MitarbeiterDetailDailyProgress({ liveTime }: { liveTime: MitarbeiterDetailLiveTime }) {
  const { weekLoading, weekError, weekStale, targetsStale, refetchWeek } = liveTime;
  const { todayTarget, todayTargetMinutes, todayTargetHint, memberBreakdown, dailyPercentage } = liveTime;
  const noTargetReason = todayTarget ? getNoTargetReason(todayTarget) : null;
  const weekFailed = weekError !== null || weekStale;
  const targetReadFailed = !todayTarget && !weekLoading && !weekFailed;

  const { workMinutes, breakMinutes, overtimeMinutes } = memberBreakdown;
  const worked = formatDuration(workMinutes);
  const summary =
    todayTargetMinutes > 0
      ? `${worked} / ${formatDuration(todayTargetMinutes)} (${dailyPercentage}%)`
      : worked;
  const progress = (
    <>
      <p className="text-sm text-muted-foreground">Tagesfortschritt</p>
      <p className={figureClass('row', 'w-48 text-center')}>{summary}</p>
      {todayTargetHint && (
        <p className="mt-2 w-48 text-center text-xs text-muted-foreground">{todayTargetHint}</p>
      )}
    </>
  );
  return (
    <StaleRegion
      stale={targetsStale && todayTarget !== undefined && !weekFailed}
      onRetry={refetchWeek}
      notice="Das Tagesziel konnte nicht aktualisiert werden und ist eventuell nicht mehr aktuell."
    >
      <MemberDay
        ring={
          todayTarget ? (
            <TimeRing
              // Only the three displayed parts belong on the ring. Presence also includes uncounted standby.
              totalMinutes={workMinutes + breakMinutes + overtimeMinutes}
              breakMinutes={breakMinutes}
              targetMinutes={todayTargetMinutes}
            >
              {progress}
            </TimeRing>
          ) : (
            <div className="text-center">{progress}</div>
          )
        }
      >
        <TimeFacts
          facts={[
            { part: 'work', label: 'Arbeit', value: worked },
            { part: 'break', label: 'Pause', value: formatDuration(breakMinutes) },
            {
              part: 'overtime',
              label: 'Überstunden heute',
              value: todayTarget ? formatDuration(overtimeMinutes) : '–',
            },
          ]}
        />
        {noTargetReason && (
          <p className="text-xs text-muted-foreground">{noTargetReason} – heute keine Sollarbeitszeit.</p>
        )}
        {targetReadFailed && (
          <SectionError
            title="Das Tagesziel konnte nicht geladen werden"
            onRetry={() => void refetchWeek()}
          />
        )}
      </MemberDay>
    </StaleRegion>
  );
}
