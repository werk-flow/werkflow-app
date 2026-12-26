'use client';

import { Marker } from '@/components/ui/marker';
import { Progress } from '@/components/ui/progress';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { memberLiveDay, type MemberStatus } from '@/lib/time-tracking/member-day';
import { getNoTargetReason, getTargetSourceHint, type DailyTarget } from '@/lib/personnel/targets';
import { HIDDEN_STATUS_HINT, type StatusVisibility } from './member-status-visibility';

interface HoursDisplayProps {
  /** The member's status today; none yet reads as nothing recorded. */
  status?: MemberStatus | undefined;
  visibility?: StatusVisibility | undefined;
  /** Resolved daily target (P1-04); without it the progress is unknown, never measured against 8h. */
  target?: DailyTarget | undefined;
  /** The row's pill already says „Ausgeschieden“, so the day does not repeat it. */
  exitShown?: boolean;
}

/** What the bar says: the share of today's target, or why there is none to measure against. */
function dayProgress(
  workedMinutes: number,
  target: DailyTarget | undefined,
  visibility: StatusVisibility,
  exitShown: boolean,
): { value: number; text: string; name: string } {
  if (visibility !== 'visible') {
    const name =
      visibility === 'hidden' ? 'Tagesfortschritt nicht sichtbar' : 'Tagesfortschritt nicht geladen';
    return { value: 0, text: '—', name };
  }
  const unmeasured = (reason: string) => ({ value: 0, text: reason, name: `Tagesfortschritt: ${reason}` });
  // A target the page could not read is unknown, never an invented 8h day.
  if (!target) return unmeasured('Tagesziel nicht geladen');
  const noTargetReason = getNoTargetReason(target);
  if (noTargetReason) {
    const day = unmeasured(noTargetReason);
    return exitShown && target.outsideEmployment === 'after_exit' ? { ...day, text: '—' } : day;
  }
  const value = Math.min((workedMinutes / target.targetMinutes) * 100, 100);
  const text = `${Math.round(value)}%`;
  return { value, text, name: `Tagesfortschritt: ${text}` };
}

export function HoursDisplay({
  status,
  visibility = 'visible',
  target,
  exitShown = false,
}: HoursDisplayProps) {
  // The server and the hydrating render show the recorded minutes, the tick
  // adds the running ones after mount, split by the day rule as the detail
  // and the week split them (`memberLiveDay`). It ticks for every running
  // activity, as the detail does: a tracked break under the automatic rule
  // still counts toward its steps.
  const nowMs = useMountedWallClockTick(60_000, status?.isClockedIn ?? false);
  const { breakdown } = memberLiveDay(status, target?.targetMinutes, nowMs);
  const day = dayProgress(breakdown.workMinutes + breakdown.overtimeMinutes, target, visibility, exitShown);
  const shownTarget = visibility === 'visible' ? target : undefined;
  const hint = visibility === 'hidden' ? HIDDEN_STATUS_HINT : shownTarget && getTargetSourceHint(shownTarget);

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" title={hint ?? undefined}>
      <div className="flex min-w-0 items-center gap-2">
        <Progress className="h-1 w-14 shrink-0" tone="info" value={day.value} label={day.name} />
        {/* A closure day carries the office's own words, which may be one long one. */}
        <span className="min-w-0 wrap-anywhere tabular-nums">{day.text}</span>
      </div>
      {/* On days without a target too (the weekend), so a missing work schedule is
          never silent. Outside employment no schedule applies. */}
      {shownTarget?.source === 'default' && !shownTarget.outsideEmployment && (
        <span role="img" aria-label="Kein Arbeitszeitmodell hinterlegt" className="text-foreground">
          <Marker name="review" secondary>
            Standardziel
          </Marker>
        </span>
      )}
    </div>
  );
}
