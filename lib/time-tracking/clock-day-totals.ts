import {
  calculateBreakMinutes,
  calculateBreakSessions,
  calculateTotalMinutes,
  calculateWorkSessions,
  sessionActivityMinutes,
} from './helpers';
import { uncountedStandbySessionMinutes } from './standby-rule';
import type { ClockTimelineSegment, LiveClockState } from '@werkflow/domain/clock-state';
import type { BreakSession, TimeEntry, WorkSession } from './types';

/**
 * The minutes recorded today, the running activity excluded: the client
 * counts that one from its start. `breakMinutes` is the tracked break before
 * the organization's break mode applies.
 */
export type ClockDayTotals = Pick<
  LiveClockState,
  | 'breakMinutes'
  | 'travelMinutes'
  | 'standbyMinutes'
  | 'uncountedStandbyMinutes'
  | 'calloutMinutes'
  | 'internalMinutes'
  | 'timelineSegments'
> & { presenceMinutes: number };

/** The day bar: the day's counted work and breaks in time order. Time without an end counts nothing. */
function dayBarSegments(
  workSessions: readonly WorkSession[],
  breakSessions: readonly BreakSession[],
): ClockTimelineSegment[] {
  return [
    ...workSessions.map(({ clockIn, durationMinutes }) => ({
      type: 'work' as const,
      start: clockIn,
      minutes: durationMinutes ?? 0,
    })),
    ...breakSessions.map(({ breakStart, durationMinutes }) => ({
      type: 'break' as const,
      start: breakStart,
      minutes: durationMinutes ?? 0,
    })),
  ]
    .flatMap(({ type, start, minutes }) =>
      start && minutes > 0 ? [{ type, minutes, startMs: Date.parse(start.timestamp) }] : [],
    )
    .sort((left, right) => left.startMs - right.startMs)
    .map(({ type, minutes }) => ({ type, minutes }));
}

/**
 * Today's totals of the day's entries, as the week counts them: the legacy
 * entries and the canonical segments' transitions with the approved
 * corrections applied, the standby by today's standby rule. A start still
 * open adds nothing.
 */
export function clockDayTotals(dayEntries: TimeEntry[], ruleCountsStandby: boolean): ClockDayTotals {
  const workSessions = calculateWorkSessions(dayEntries);
  const breakSessions = calculateBreakSessions(dayEntries);
  const breakMinutes = calculateBreakMinutes(breakSessions);
  return {
    presenceMinutes: calculateTotalMinutes(workSessions) + breakMinutes,
    breakMinutes,
    ...sessionActivityMinutes(workSessions),
    uncountedStandbyMinutes: uncountedStandbySessionMinutes(workSessions, ruleCountsStandby),
    timelineSegments: dayBarSegments(workSessions, breakSessions),
  };
}
