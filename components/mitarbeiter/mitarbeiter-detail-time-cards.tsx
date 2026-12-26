'use client';

import { Clock, BarChart3 } from 'lucide-react';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';

import { EmptyState } from '@/components/ui/empty-state';
import { Progress } from '@/components/ui/progress';
import { SectionError } from '@/components/ui/section-error';
import { StatusBadge } from './status-badge';
import { WeekChart } from '@/components/shared/week-chart';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { getNoTargetReason } from '@/lib/personnel/targets';
import { recentTimeLabel } from '@/lib/ui/recent-time-label';
import { cn, formatBerlinTime } from '@/lib/utils';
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

/** The live status card and the weekly hours card of the left column. */
export function MitarbeiterDetailTimeCards({ liveTime }: MitarbeiterDetailTimeCardsProps) {
  const { status, statusError, statusStale, refetchStatus, memberBreakdown, todayTarget } = liveTime;

  return (
    <>
      {/* Live Status Card (compact) */}
      <div className="rounded-lg border bg-card p-3 sm:p-4">
        <SectionTitle icon={<Clock className="size-4" />} className="mb-3">
          Aktueller Status
        </SectionTitle>
        {statusError && !statusStale ? (
          <SectionError
            title="Der aktuelle Status konnte nicht geladen werden"
            onRetry={() => void refetchStatus()}
          />
        ) : (
          <StaleRegion stale={statusStale} onRetry={refetchStatus} className="space-y-2.5">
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

            <MitarbeiterDetailDailyProgress liveTime={liveTime} />

            {/* Time breakdown indicators */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-xs">
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-success-mid" />
                <span className="text-muted-foreground">Arbeit</span>
                <span className="font-medium tabular-nums">
                  {formatDuration(memberBreakdown.workMinutes)}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-warning-mid" />
                <span className="text-muted-foreground">Pause</span>
                <span className="font-medium tabular-nums">
                  {memberBreakdown.breakMinutes > 0 ? formatDuration(memberBreakdown.breakMinutes) : '0 Min.'}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-info-mid" />
                <span className="text-muted-foreground">Überstunden heute</span>
                <span className="font-medium tabular-nums">
                  {!todayTarget
                    ? '–'
                    : memberBreakdown.overtimeMinutes > 0
                      ? formatDuration(memberBreakdown.overtimeMinutes)
                      : '0 Min.'}
                </span>
              </span>
            </div>
          </StaleRegion>
        )}
      </div>

      <MitarbeiterDetailWeekCard liveTime={liveTime} />
    </>
  );
}

/** The week's attendance and hours, or the failure of its read with a retry. */
function MitarbeiterDetailWeekCard({ liveTime }: MitarbeiterDetailTimeCardsProps) {
  const { weekData, weekStale, weekError, refetchWeek, weekTargets, todayIndex, weekLabel } = liveTime;
  const { liveTotalMinutes, memberBreakdown } = liveTime;

  return (
    <div className="rounded-lg border bg-card p-3 sm:p-4">
      <SectionTitle className="mb-3">
        <BarChart3 className="size-4" />
        Anwesenheit & Stunden
      </SectionTitle>
      {weekError && !weekStale ? (
        <SectionError
          title="Die Stunden dieser Woche konnten nicht geladen werden"
          onRetry={() => void refetchWeek()}
        />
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
    </div>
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

  return (
    <StaleRegion
      stale={targetsStale && todayTarget !== undefined && !weekFailed}
      onRetry={refetchWeek}
      notice="Das Tagesziel konnte nicht aktualisiert werden und ist eventuell nicht mehr aktuell."
      className="space-y-1"
    >
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Tagesfortschritt</span>
        <span
          className={cn(
            'font-medium tabular-nums',
            todayTargetMinutes > 0 && dailyPercentage >= 100 ? 'text-success-text' : 'text-foreground',
          )}
        >
          {todayTargetMinutes > 0
            ? `${formatDuration(memberBreakdown.workMinutes)} / ${formatDuration(todayTargetMinutes)} (${dailyPercentage}%)`
            : formatDuration(memberBreakdown.workMinutes)}
        </span>
      </div>
      <Progress value={dailyPercentage} label="Tagesfortschritt" className="h-2" tone="success" />
      {noTargetReason && (
        <p className="text-xs text-muted-foreground">{noTargetReason} – heute keine Sollarbeitszeit.</p>
      )}
      {targetReadFailed && (
        <SectionError title="Das Tagesziel konnte nicht geladen werden" onRetry={() => void refetchWeek()} />
      )}
      {todayTargetHint && <p className="text-xs text-muted-foreground">{todayTargetHint}</p>}
    </StaleRegion>
  );
}
