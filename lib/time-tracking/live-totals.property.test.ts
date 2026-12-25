import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import {
  LIVE_DAY_END,
  LIVE_DAY_START,
  type LiveDay,
  standbyAfterArbitrary,
  liveClockStateOf,
  liveDayArbitrary,
  liveDayEntriesOf,
  liveDayPolicyArbitrary,
  liveDayTargetArbitrary,
  liveDayWithReclassifiableSegmentArbitrary,
  liveDayWithRuleChangeArbitrary,
  reclassification,
  weekDayOf,
  withStandbyAfter,
} from '@/lib/testing/live-day-arbitraries';
import { applyApprovedTimeCorrections, correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { applyTransitionEcho } from '@werkflow/domain/clock-echo';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { liveMinutes } from '@werkflow/domain/live-minutes';
import { todayRunningSince } from './helpers';
import { computeZeiterfassungLiveTotals } from './live-totals';
import type { BreakPolicy } from './settings';

const { clockTotalsState } = await import('./canonical-clock-state');

// Property tests (docs/technical/testing.md, "Property tests"). The rules come from
// docs/features/time-tracking.md, "Break rule" and "Targets": the automatic steps count the day's
// presence without standby; standby is working time; overtime is the work beyond the target, and
// an unknown target owes none; a day counts by the rule in force at its last entry. Today's live
// totals on the Zeiterfassung dashboard split the day as the week splits it once the day has
// ended, from the same records: the approved corrections applied.

afterEach(() => setSystemTime());

const DAY_WINDOW = { fromMs: LIVE_DAY_START.getTime(), toMs: LIVE_DAY_END.getTime() };

/** What the dashboard shows of a clock state; today counts the running activity from midnight at the earliest. */
function shownTotals(state: LiveClockState, target: number | undefined, nowMs: number) {
  const presence = liveMinutes(
    state.todayMinutes,
    todayRunningSince(state.isClockedIn ? state.statusStartedAt : null, nowMs),
    nowMs,
  );
  return { presence, totals: computeZeiterfassungLiveTotals(state, presence, target, nowMs) };
}

/** The dashboard's totals at `nowMs`, from the clock state the server builds of the day's corrected entries. */
function dashboardTotals(
  day: LiveDay,
  policy: BreakPolicy,
  target: number | undefined,
  applications: TimeCorrectionApplicationProjection[] = [],
) {
  const now = new Date(day.nowMs);
  setSystemTime(now);
  const dayEntries = correctedEntriesInWindow(
    liveDayEntriesOf(day.segments, now),
    applications,
    'org',
    DAY_WINDOW,
  );
  const state = liveClockStateOf(
    day.segments,
    clockTotalsState(dayEntries, policy, day.running !== null, now),
    day.nowMs,
  );
  return { state, ...shownTotals(state, target, day.nowMs) };
}

describe('Today’s live totals on the dashboard', () => {
  test('split the day at any moment as the week splits it once it ends then', () => {
    fc.assert(
      fc.property(liveDayArbitrary, liveDayPolicyArbitrary, liveDayTargetArbitrary, (day, policy, target) => {
        const { presence, totals } = dashboardTotals(day, policy, target);
        const { workMinutes, breakMinutes, overtimeMinutes } = totals.breakdown;

        expect(presence).toBe(day.presenceMinutes);
        expect(totals.liveStandbyMinutes + totals.liveUncountedStandbyMinutes).toBe(day.standbyMinutes);
        expect(weekDayOf(day, policy, target)).toMatchObject({ workMinutes, breakMinutes, overtimeMinutes });
        // Standby the rule does not count is presence, never working time.
        expect(workMinutes + overtimeMinutes + breakMinutes + totals.liveUncountedStandbyMinutes).toBe(
          day.presenceMinutes,
        );
      }),
    );
  });

  test('split the day by the rule at its last entry, also when the rule changed after clock-out', () => {
    fc.assert(
      fc.property(liveDayWithRuleChangeArbitrary, liveDayTargetArbitrary, ({ day, policy }, target) => {
        const { workMinutes, breakMinutes, overtimeMinutes } = dashboardTotals(day, policy, target).totals
          .breakdown;

        expect(weekDayOf(day, policy, target)).toMatchObject({ workMinutes, breakMinutes, overtimeMinutes });
      }),
    );
  });

  test('split a day with a same-day reclassification as the corrected week does', () => {
    fc.assert(
      fc.property(
        liveDayWithReclassifiableSegmentArbitrary,
        liveDayPolicyArbitrary,
        liveDayTargetArbitrary,
        ({ day, segmentId }, policy, target) => {
          const applications = [reclassification(day.segments, segmentId, new Date(day.nowMs))];
          const { totals } = dashboardTotals(day, policy, target, applications);
          const { workMinutes, breakMinutes, overtimeMinutes } = totals.breakdown;
          const week = weekDayOf(day, policy, target, (entries) =>
            applyApprovedTimeCorrections(entries, applications, 'org'),
          );

          expect(week).toMatchObject({
            workMinutes,
            breakMinutes,
            overtimeMinutes,
            standbyMinutes: totals.liveStandbyMinutes + totals.liveUncountedStandbyMinutes,
          });
        },
      ),
    );
  });

  test('deduct the same break whether or not standby follows, running or ended, on site or not', () => {
    fc.assert(
      fc.property(
        liveDayArbitrary.filter((day) => day.running === null),
        standbyAfterArbitrary,
        fc.boolean(),
        fc.constantFrom('unspecified', 'on_site'),
        liveDayPolicyArbitrary,
        liveDayTargetArbitrary,
        (day, standby, running, place, policy, target) => {
          const before = dashboardTotals(day, policy, target).totals.breakdown;
          const after = dashboardTotals(withStandbyAfter(day, standby, running, place), policy, target).totals
            .breakdown;
          // Standby on site always is working time; without a place only where the rule counts it.
          const counted = place === 'on_site' || policy.standbyRules.length > 0 ? standby : 0;
          expect(after.breakMinutes).toBe(before.breakMinutes);
          expect(after.workMinutes + after.overtimeMinutes).toBe(
            before.workMinutes + before.overtimeMinutes + counted,
          );
        },
      ),
    );
  });

  test('stay the same when the running activity ends, also one from the day before', () => {
    fc.assert(
      fc.property(
        liveDayArbitrary.filter((day) => day.running !== null),
        fc.integer({ min: 0, max: 1200 }),
        liveDayPolicyArbitrary,
        liveDayTargetArbitrary,
        (day, startedEarlier, policy, target) => {
          const { state } = dashboardTotals(day, policy, target);
          const startMs = Date.parse(state.statusStartedAt ?? '') - startedEarlier * 60_000;
          const running = { ...state, statusStartedAt: new Date(startMs).toISOString() };
          const ended = applyTransitionEcho(
            running,
            null,
            { outcome: 'ended', sessionId: 'session', segmentId: null, version: 2, recoveryReason: null },
            new Date(day.nowMs),
          );
          expect(shownTotals(ended, target, day.nowMs)).toEqual(shownTotals(running, target, day.nowMs));
        },
      ),
    );
  });

  test('owe overtime only past a known target, never a negative one', () => {
    fc.assert(
      fc.property(liveDayArbitrary, liveDayPolicyArbitrary, liveDayTargetArbitrary, (day, policy, target) => {
        const { breakdown, liveUncountedStandbyMinutes } = dashboardTotals(day, policy, target).totals;
        const worked = day.presenceMinutes - breakdown.breakMinutes - liveUncountedStandbyMinutes;
        expect(breakdown.overtimeMinutes).toBe(target === undefined ? 0 : Math.max(0, worked - target));
        expect(breakdown.workMinutes).toBe(target === undefined ? worked : Math.min(worked, target));
      }),
    );
  });
});
