'use client';

import type { ReactNode } from 'react';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { StaleRegion } from '@/components/shared/stale-region';
import { TimeFacts, TimeRing } from '@/components/shared/time-ring';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { describeClockActivity, todayWorkingTime } from '@/lib/time-tracking/clock-day-summary';
import { describeNoTargetToday, type DailyTarget } from '@/lib/personnel/targets';
import type { LiveClockState } from '@/lib/time-tracking/types';
import type { ZeiterfassungLiveTotals } from '@/lib/time-tracking/live-totals';
import { figureClass } from '@/components/ui/figure';
import { recentTimeLabel } from '@/lib/ui/recent-time-label';
import { cn, formatBerlinTime } from '@/lib/utils';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { DayColumns } from './zeiterfassung-dashboard-layout';

/** Words that stay on one line, such as a number with its unit. */
function Unbroken({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

/**
 * Since when, while the clock runs, naming the day once it is an earlier one: a forgotten clock-out never
 * reads as today's start.
 */
function ClockedInSince({
  state,
  nowMs,
  className,
}: {
  state: LiveClockState;
  nowMs: number | null;
  className: string;
}) {
  if (!state.isClockedIn || !state.clockInTime) return null;
  // Until the client knows the time, the state's own instant stands in, the same on both sides of hydration.
  const now = new Date(nowMs ?? state.fetchedAt);
  const since =
    formatBerlinLocalDate(state.clockInTime) < formatBerlinLocalDate(now)
      ? recentTimeLabel(state.clockInTime, now)
      : formatBerlinTime(state.clockInTime);
  return (
    <span className={cn('text-muted-foreground', className)}>
      Eingestempelt seit <Unbroken>{since} Uhr</Unbroken>
    </span>
  );
}

/** What runs now. From the tablet on, since when stands beside it; the phone shows it in the ring. */
function ActivityLine({ state, nowMs }: { state: LiveClockState; nowMs: number | null }) {
  const activity = describeClockActivity(state);
  return (
    <p className="text-base font-semibold">
      <span className={statusMarkColor('clockActivitySentence', activity.tone)}>{activity.sentence}</span>{' '}
      <ClockedInSince
        state={state}
        nowMs={nowMs}
        className="text-sm font-normal whitespace-nowrap max-md:hidden"
      />
    </p>
  );
}

/** Today's target, or why today has none. While the target is unknown it says nothing, never 8 h. */
function TodayTarget({
  target,
  workPercentage,
}: {
  target: DailyTarget | undefined;
  workPercentage: number | null;
}) {
  if (!target) return null;
  const halfDay = target.absence?.portion === 'half_day';
  return (
    <p className="mt-1 text-sm text-muted-foreground">
      {describeNoTargetToday(target) ?? (
        <>
          {halfDay
            ? target.absence?.type === 'sickness'
              ? 'Halber Tag Krankmeldung – '
              : 'Halber Urlaubstag – '
            : null}
          Tagesziel: <Unbroken>{formatDuration(target.targetMinutes)}</Unbroken>
          {!halfDay && workPercentage !== null ? (
            <>
              {' '}
              <Unbroken>({workPercentage}% erreicht)</Unbroken>
            </>
          ) : null}
        </>
      )}
    </p>
  );
}

/** Today's working time, break and overtime, and what the working time is made of once it holds more than work. */
function TodaySplit({ totals }: { totals: ZeiterfassungLiveTotals }) {
  const { breakdown } = totals;
  const { workingMinutes, parts } = todayWorkingTime(breakdown, {
    travel: totals.liveTravelMinutes,
    standby: totals.liveStandbyMinutes,
    callout: totals.liveCalloutMinutes,
    internal_activity: totals.liveInternalMinutes,
  });

  return (
    <div className="mt-4 space-y-2">
      <TimeFacts
        facts={[
          {
            part: 'work',
            label: breakdown.overtimeMinutes > 0 ? 'Reguläre Arbeitszeit' : 'Arbeitszeit',
            value: formatDuration(breakdown.workMinutes),
            detail:
              parts.length > 0 ? (
                <span data-testid="today-work-parts">
                  {breakdown.overtimeMinutes > 0 ? (
                    <>
                      Gesamt <Unbroken>{formatDuration(workingMinutes)}</Unbroken>, davon{' '}
                    </>
                  ) : (
                    'Davon '
                  )}
                  {parts.map((part, index) => (
                    <span key={part.kind}>
                      {index > 0 ? ' ' : null}
                      {/* The dot stays with the part before it, so no line begins with one. */}
                      <Unbroken>
                        {part.label} {formatDuration(part.minutes)}
                        {index < parts.length - 1 ? ' ·' : null}
                      </Unbroken>
                    </span>
                  ))}
                </span>
              ) : null,
          },
          { part: 'break', label: 'Pause', value: formatDuration(breakdown.breakMinutes) },
          {
            part: 'overtime',
            label: 'Überstunden heute',
            value: formatDuration(breakdown.overtimeMinutes),
            testId: 'today-overtime',
          },
        ]}
      />
      {totals.liveUncountedStandbyMinutes > 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="today-uncounted-standby">
          Bereitschaft ohne Einsatz <Unbroken>{formatDuration(totals.liveUncountedStandbyMinutes)}</Unbroken>{' '}
          – keine Arbeitszeit
        </p>
      ) : null}
    </div>
  );
}

/**
 * The automatic break the day is counted by, with its numbers. Its steps count the ring's time without
 * standby (`computeDayBreakdown`), so a day with standby says so. A manual rule deducts nothing by itself.
 */
function BreakRule({ state, hasStandby }: { state: LiveClockState; hasStandby: boolean }) {
  // A closed day counts by the rule at its last entry, a running one by the current rule (live-totals.ts).
  const rule = state.dayBreakPolicy ?? state.breakPolicy;
  if (rule.breakMode !== 'automatic') return null;
  // A step of 0 minutes deducts nothing, so it is no rule to name.
  const [first, second] = [
    { thresholdMinutes: rule.autoBreakThresholdMinutes, durationMinutes: rule.autoBreakDurationMinutes },
    ...(rule.secondStep ? [rule.secondStep] : []),
  ].filter((step) => step.durationMinutes > 0);
  if (!first) return null;
  // „1 Std.“ and „1 Min.“ are singular.
  const verb = first.durationMinutes === 60 || first.durationMinutes === 1 ? 'wird' : 'werden';
  return (
    <p className="mt-2 text-xs text-muted-foreground" data-testid="today-break-rule">
      Ab <Unbroken>{formatDuration(first.thresholdMinutes)}</Unbroken> Gesamtzeit
      {hasStandby ? ' ohne Bereitschaft' : ''} {verb} dir automatisch{' '}
      <Unbroken>{formatDuration(first.durationMinutes)}</Unbroken> Pause abgezogen
      {second ? (
        <>
          , ab <Unbroken>{formatDuration(second.thresholdMinutes)}</Unbroken> insgesamt{' '}
          {/* „Min.“ and „Std.“ already end the sentence. */}
          <Unbroken>{formatDuration(second.durationMinutes)}</Unbroken>
        </>
      ) : (
        '.'
      )}
    </p>
  );
}

type ZeiterfassungDashboardHeroProps = {
  effectiveState: LiveClockState;
  liveTime: string;
  liveTotalMinutes: number;
  /** The instant of the live time; null before the client knows it. */
  nowMs: number | null;
  todayTarget: DailyTarget | undefined;
  todayTargetHint: string | null;
  /** The last targets read failed: today's target is the last known one. */
  targetsStale: boolean;
  /** The week's read, targets included. */
  onRetryTargets: () => Promise<unknown>;
  totals: ZeiterfassungLiveTotals;
};

export function ZeiterfassungDashboardHero({
  effectiveState,
  liveTime,
  liveTotalMinutes,
  nowMs,
  todayTarget,
  todayTargetHint,
  targetsStale,
  onRetryTargets,
  totals,
}: ZeiterfassungDashboardHeroProps) {
  const { breakdown, ringTimelineSegments, workPercentage } = totals;

  // The ring, the target line and today's overtime all measure against the
  // target: a failed target read marks them together. The recorded time stays readable.
  return (
    <StaleRegion
      stale={targetsStale && todayTarget !== undefined}
      onRetry={onRetryTargets}
      notice="Das Tagesziel konnte nicht aktualisiert werden und ist eventuell nicht mehr aktuell."
    >
      <DayColumns
        ring={
          <TimeRing
            // Standby that is no working time fills no part of the ring and no overtime; its
            // minutes run inside the timeline, so the ring then draws from the totals alone.
            totalMinutes={liveTotalMinutes - totals.liveUncountedStandbyMinutes}
            breakMinutes={breakdown.breakMinutes}
            timelineSegments={totals.liveUncountedStandbyMinutes > 0 ? undefined : ringTimelineSegments}
            // An unknown target draws no overtime ring, never one past 8 h.
            targetMinutes={todayTarget?.targetMinutes ?? Number.POSITIVE_INFINITY}
          >
            <span className={figureClass('running')}>{liveTime}</span>
            <span className="relative mt-1 text-sm text-muted-foreground">
              <span>Gesamtzeit</span>{' '}
              {/*
               * On the phone the day's lines under the ring then end above the clock dock. The line hangs
               * below, so the total stays in the ring's wide middle, and it wraps before the ring's edge.
               */}
              <ClockedInSince
                state={effectiveState}
                nowMs={nowMs}
                className="absolute top-full left-1/2 mt-1 w-44 -translate-x-1/2 text-center text-xs md:hidden"
              />
            </span>
          </TimeRing>
        }
      >
        <ActivityLine state={effectiveState} nowMs={nowMs} />
        <TodayTarget target={todayTarget} workPercentage={workPercentage} />
        <TodaySplit totals={totals} />
        {todayTargetHint ? <p className="mt-2 text-xs text-muted-foreground">{todayTargetHint}</p> : null}
        <BreakRule
          state={effectiveState}
          // A standby that has just begun has no minutes yet.
          hasStandby={
            effectiveState.currentActivity?.kind === 'standby' ||
            totals.liveStandbyMinutes + totals.liveUncountedStandbyMinutes > 0
          }
        />
      </DayColumns>
    </StaleRegion>
  );
}
