import { describe, expect, test } from 'bun:test';
import { applyTransitionEcho } from './clock-echo';
import type { LiveClockState } from './clock-state';
import { WORKER, WORKING } from './fixtures/clock-state';
import { jobOnClock, pausedJobOf, withPausedJob } from './paused-job';
import { storedClockSchema } from './stored-clock';
import { storedClockFacts } from './stored-clock-facts';
import { outboxWithClock } from './time-outbox';

const JOB_ID = WORKING.activeJobId;
const BREAK = { kind: 'break', allocationKind: 'none' } as const;
const WITHOUT_JOB = { kind: 'work', allocationKind: 'unallocated', jobId: null } as const;
const INTERNAL = {
  kind: 'internal_activity',
  allocationKind: 'internal_activity',
  internalType: 'meeting',
} as const;

/** `WORKING` one step later: the person took a break, and the server still names the job. */
const PAUSED: LiveClockState = {
  ...WORKING,
  status: 'on_break',
  isOnBreak: true,
  sessionVersion: 4,
  currentSegmentId: 'break',
  currentActivity: BREAK,
  activeJobId: null,
};
/** The same break once the office finished or parked the job. */
const WITHHELD: LiveClockState = { ...PAUSED, resumeActivity: WITHOUT_JOB };

const step = (version: number, segmentId = 'next') => ({
  outcome: 'active' as const,
  sessionId: WORKING.sessionId,
  segmentId,
  version,
  recoveryReason: null,
});

describe('a break whose job the server withholds', () => {
  test('keeps the job of the same break, also from one read to the next', () => {
    const first = withPausedJob(WITHHELD, PAUSED);
    const second = withPausedJob({ ...WITHHELD, sessionVersion: 5 }, first);
    expect([pausedJobOf(first), pausedJobOf(second)]).toEqual([JOB_ID, JOB_ID]);
    // What the next step goes on with stays the server's.
    expect(second.resumeActivity).toEqual(WITHOUT_JOB);
  });

  test.each<[string, LiveClockState, LiveClockState | null]>([
    ['nothing known before', WITHHELD, null],
    ['another session', WITHHELD, { ...PAUSED, sessionId: 'other' }],
    ['another break', WITHHELD, { ...PAUSED, currentSegmentId: 'earlier' }],
    [
      'breaks nobody can tell apart',
      { ...WITHHELD, currentSegmentId: null },
      { ...PAUSED, currentSegmentId: null },
    ],
    // An approved correction may have taken the job off this work without a new version of the session.
    ['the work before it', WITHHELD, WORKING],
    ['a break from something else', { ...PAUSED, resumeActivity: INTERNAL }, withPausedJob(WITHHELD, PAUSED)],
    [
      'no break',
      { ...WORKING, activeJobId: null, currentActivity: WITHOUT_JOB, resumeActivity: WITHOUT_JOB },
      PAUSED,
    ],
  ])('names no job after %s', (_, next, before) => {
    expect(withPausedJob(next, before)).toBe(next);
    expect(jobOnClock(next)).toBeNull();
  });

  test('never names a job where the clock names something else', () => {
    const paused = withPausedJob(WITHHELD, PAUSED);
    expect(pausedJobOf(paused)).toBe(JOB_ID);
    expect(pausedJobOf({ ...paused, resumeActivity: INTERNAL })).toBeNull();
    expect(pausedJobOf({ ...paused, resumeActivity: null })).toBeNull();
  });

  test('takes the job the server names again', () => {
    const named = withPausedJob(PAUSED, withPausedJob(WITHHELD, PAUSED));
    expect(named).toBe(PAUSED);
  });
});

describe('a tap of the phone', () => {
  test('to a break keeps the job it interrupts, though the server already withholds it', () => {
    const working = { ...WORKING, resumeActivity: WITHOUT_JOB };
    const paused = applyTransitionEcho(working, BREAK, step(4, 'break'));
    expect(pausedJobOf(paused)).toBe(JOB_ID);
    expect(paused.resumeActivity).toEqual(WITHOUT_JOB);
  });

  test('to a break names no job where the clock goes on with something else', () => {
    const working = { ...WORKING, resumeActivity: INTERNAL };
    expect(applyTransitionEcho(working, BREAK, step(4, 'break'))).not.toHaveProperty('pausedJobId');
  });

  test('to anything else ends the memory, also for the break after it', () => {
    const paused = withPausedJob(WITHHELD, PAUSED);
    const resumed = applyTransitionEcho(paused, WITHOUT_JOB, step(5));
    const ended = applyTransitionEcho(paused, null, { ...step(5), outcome: 'ended', sessionId: null });
    const later = applyTransitionEcho(resumed, BREAK, step(6));
    expect([resumed, ended, later].map(jobOnClock)).toEqual([null, null, null]);
    expect([resumed, ended, later].filter((clock) => 'pausedJobId' in clock)).toEqual([]);
  });
});

test('the kept clock takes the job along when a read withholds it, and gives it back after a restart', () => {
  const readAt = new Date('2026-11-11T08:00:00.000Z');
  const first = outboxWithClock({ clock: null, events: [] }, WORKER, { state: PAUSED, readAt }, 'one');
  if (!first) throw new Error('The clock was refused.');
  const base = outboxWithClock(first, WORKER, { state: WITHHELD, readAt }, 'one')?.clock?.base;
  if (!base) throw new Error('The clock was refused.');
  const restored = storedClockSchema.parse(JSON.parse(JSON.stringify(storedClockFacts(base))));
  expect(pausedJobOf(restored)).toBe(JOB_ID);
  // A clock without such a break is stored as before.
  expect('pausedJobId' in storedClockFacts(PAUSED)).toBe(false);
});
