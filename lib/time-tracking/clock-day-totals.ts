import {
  buildClockTimelineSegments,
  calculateBreakMinutes,
  calculateBreakSessions,
  calculateTotalMinutes,
  calculateWorkSessions,
  sessionActivityMinutes,
} from './helpers';
import { uncountedStandbySessionMinutes } from './standby-rule';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { TimeEntry } from './types';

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

/**
 * Today's totals of the day's entries, as the week counts them: the legacy
 * entries and the canonical segments' transitions with the approved
 * corrections applied, the standby by today's standby rule. A start still
 * open adds nothing.
 */
export function clockDayTotals(
  dayEntries: TimeEntry[],
  now: Date,
  ruleCountsStandby: boolean,
): ClockDayTotals {
  const workSessions = calculateWorkSessions(dayEntries);
  const breakMinutes = calculateBreakMinutes(calculateBreakSessions(dayEntries));
  return {
    presenceMinutes: calculateTotalMinutes(workSessions) + breakMinutes,
    breakMinutes,
    ...sessionActivityMinutes(workSessions),
    uncountedStandbyMinutes: uncountedStandbySessionMinutes(workSessions, ruleCountsStandby),
    timelineSegments: buildClockTimelineSegments(dayEntries, now, {
      sameLocalDayOnly: true,
      includeOpenSegment: false,
    }),
  };
}
