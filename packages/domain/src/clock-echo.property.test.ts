import { describe, expect, test } from 'bun:test';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import fc from 'fast-check';
import { formatBerlinLocalDate } from './berlin';
import { applyTransitionEcho } from './clock-echo';
import type { LiveClockState } from './clock-state';
import { berlinDateArbitrary, berlinMidnightMs } from './fixtures/berlin-arbitraries';
import { SESSION_ID, WORKER, WORKING } from './fixtures/clock-state';
import { clockDeviceView, outboxWithEvent } from './time-outbox';
import type { TimeOutbox } from './time-outbox-record';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Feedback": a clock action shows today's minutes at once, and today counts a running activity
// from its Berlin midnight at the earliest, as the live counter does, online and without signal.

const MINUTE_MS = 60_000;

const activityArbitrary = fc.constantFrom<TimeActivitySelection>(
  { kind: 'work', allocationKind: 'unallocated', jobId: null },
  { kind: 'callout', allocationKind: 'unallocated', jobId: null },
  {
    kind: 'travel',
    allocationKind: 'unallocated',
    jobId: null,
    travelRoute: 'unspecified',
    travelRole: 'unspecified',
  },
  { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'internal_work' },
  { kind: 'standby', allocationKind: 'none', standbyContext: 'unspecified' },
  { kind: 'standby', allocationKind: 'none', standbyContext: 'on_site' },
  { kind: 'break', allocationKind: 'none' },
);

type Part = { activity: TimeActivitySelection; from: number; until: number };

/** Activities that follow each other, often over a midnight or a clock change; the clock is read during the first. */
const shiftArbitrary = fc
  .record({
    date: berlinDateArbitrary,
    startMinute: fc.integer({ min: 0, max: 1439 }),
    activities: fc.array(
      fc.record({ activity: activityArbitrary, minutes: fc.integer({ min: 1, max: 1000 }) }),
      { minLength: 1, maxLength: 4 },
    ),
    readAfterPercent: fc.integer({ min: 0, max: 100 }),
    earlierMinutes: fc.integer({ min: 0, max: 300 }),
    standbyCounts: fc.boolean(),
  })
  .map(({ date, startMinute, activities, readAfterPercent, earlierMinutes, standbyCounts }) => {
    let from = berlinMidnightMs(date) + startMinute * MINUTE_MS;
    const parts = activities.map(({ activity, minutes }): Part => {
      const part = { activity, from, until: from + minutes * MINUTE_MS };
      from = part.until;
      return part;
    });
    const [running] = parts;
    if (!running) throw new Error('A shift has an activity.');
    const readMinutes = Math.floor(((running.until - running.from) / MINUTE_MS) * (readAfterPercent / 100));
    const start = new Date(running.from).toISOString();
    const onBreak = running.activity.kind === 'break';
    const read: LiveClockState = {
      ...WORKING,
      status: onBreak ? 'on_break' : 'working',
      isOnBreak: onBreak,
      clockInTime: start,
      statusStartedAt: start,
      breakStartTime: onBreak ? start : null,
      currentActivity: running.activity,
      todayMinutes: earlierMinutes,
      workMinutes: earlierMinutes,
      standbyCountsAsWorkingTime: standbyCounts,
      fetchedAt: new Date(running.from + readMinutes * MINUTE_MS).toISOString(),
    };
    return { read, running, parts, earlierMinutes, standbyCounts };
  });

/** What a day holds of the activities, from its Berlin midnight on, beside earlier work of that day. */
function countedOn(day: string, parts: readonly Part[], earlierMinutes: number, standbyCounts: boolean) {
  const midnight = berlinMidnightMs(day);
  const minutesOf = (matches: (activity: TimeActivitySelection) => boolean) =>
    parts
      .filter(({ activity }) => matches(activity))
      .reduce((sum, { from, until }) => sum + Math.max(0, until - Math.max(from, midnight)) / MINUTE_MS, 0);
  const uncounted = minutesOf(
    (activity) => activity.kind === 'standby' && activity.standbyContext !== 'on_site' && !standbyCounts,
  );
  const breaks = minutesOf(({ kind }) => kind === 'break');
  const presence = earlierMinutes + minutesOf(() => true);
  return {
    todayMinutes: presence,
    workMinutes: presence - breaks - uncounted,
    breakMinutes: breaks,
    trackedBreakMinutes: breaks,
    travelMinutes: minutesOf(({ kind }) => kind === 'travel'),
    standbyMinutes: minutesOf(({ kind }) => kind === 'standby'),
    uncountedStandbyMinutes: uncounted,
    calloutMinutes: minutesOf(({ kind }) => kind === 'callout'),
    internalMinutes: minutesOf(({ kind }) => kind === 'internal_activity'),
  };
}

describe('The clock right after an action', () => {
  test('counts for today what ran since midnight, and keeps the start of the shift', () => {
    fc.assert(
      fc.property(
        shiftArbitrary,
        activityArbitrary,
        ({ read, running, earlierMinutes, standbyCounts }, next) => {
          const at = new Date(running.until);
          const answer = { sessionId: SESSION_ID, segmentId: null, version: 4, recoveryReason: null };
          const counted = countedOn(formatBerlinLocalDate(at), [running], earlierMinutes, standbyCounts);
          const switched = applyTransitionEcho(read, next, { ...answer, outcome: 'active' }, at);

          expect(applyTransitionEcho(read, null, { ...answer, outcome: 'ended' }, at)).toMatchObject(counted);
          expect(switched).toMatchObject({ ...counted, clockInTime: read.clockInTime });
        },
      ),
    );
  });

  test('counts the same for a chain without signal, on the day of its last action', () => {
    fc.assert(
      fc.property(shiftArbitrary, ({ read, parts, earlierMinutes, standbyCounts }) => {
        const outbox = parts.reduce<TimeOutbox>(
          (kept, { until }, index) => {
            const next = parts[index + 1];
            const added = outboxWithEvent(kept, WORKER, {
              command: {
                operationId: `action-${index}`,
                action: next ? 'switch' : 'end',
                expectedSessionId: SESSION_ID,
                expectedVersion: 3,
                selection: next?.activity ?? null,
              },
              base: read,
              readAt: new Date(read.fetchedAt),
              capturedAt: new Date(until),
              triedOnline: false,
              wipeGeneration: 'signal-1',
            });
            if (!added) throw new Error('The outbox keeps every action.');
            return added;
          },
          { clock: null, events: [] },
        );
        const ended = new Date(parts.at(-1)?.until ?? 0);
        const day = formatBerlinLocalDate(ended);
        const readThatDay = formatBerlinLocalDate(read.fetchedAt) === day;

        expect(clockDeviceView(outbox, ended)?.state).toMatchObject(
          countedOn(day, parts, readThatDay ? earlierMinutes : 0, standbyCounts),
        );
      }),
    );
  });
});
