import { expect, test } from 'bun:test';
import { CLOCKED_OUT, WORKING } from './fixtures/clock-state';
import { keptClockAt } from './kept-clock';
import { todayRunningSince } from './live-minutes';

// 20:00 in Berlin on 11 November; the session runs since 07:00.
const FETCHED = '2026-11-11T19:00:00.000Z';
const minutes = { todayMinutes: 285, workMinutes: 255, breakMinutes: 30, trackedBreakMinutes: 30 };
const shift = {
  ...WORKING,
  ...minutes,
  timelineSegments: [{ type: 'work' as const, minutes: 255 }],
  fetchedAt: FETCHED,
};
const at = (instant: string) => new Date(instant);

test('until midnight in Berlin a kept clock is the same one', () => {
  expect(keptClockAt(shift, at('2026-11-11T22:59:59.000Z'))).toBe(shift);
  // A phone whose clock was set back makes no new day.
  expect(keptClockAt(shift, at('2026-11-10T12:00:00.000Z'))).toBe(shift);
});

test('from midnight its closed minutes are none of the new day’s, and the activity counts from there', () => {
  const now = at('2026-11-11T23:30:00.000Z');
  const kept = keptClockAt(shift, now);
  expect(kept).toMatchObject({ todayMinutes: 0, workMinutes: 0, breakMinutes: 0, trackedBreakMinutes: 0 });
  expect(kept.timelineSegments).toEqual([]);
  expect([kept.sessionId, kept.recoveryReason]).toEqual([shift.sessionId, null]);
  expect(todayRunningSince(kept.statusStartedAt, now.getTime())).toBe('2026-11-11T23:00:00.000Z');
});

test('a session that runs longer than 24 hours needs its recovery, and an ended one never does', () => {
  expect(keptClockAt(shift, at('2026-11-12T06:00:00.000Z')).recoveryReason).toBeNull();
  expect(keptClockAt(shift, at('2026-11-12T06:00:01.000Z')).recoveryReason).toBe('unusually_long');
  const marked = { ...shift, recoveryReason: 'open_segment_missing' };
  expect(keptClockAt(marked, at('2026-11-14T06:00:00.000Z')).recoveryReason).toBe('open_segment_missing');
  expect(keptClockAt(CLOCKED_OUT, at('2026-11-14T06:00:00.000Z')).recoveryReason).toBeNull();
});

test.each([
  ['later', '2026-11-11T07:00:00.000Z'],
  ['earlier', '2026-11-11T05:00:00.000Z'],
])('moving the displayed start %s leaves recovery due only after 24 recorded hours', (_, clockInTime) => {
  const corrected = { ...shift, clockInTime, recoveryMeasuredFrom: '2026-11-11T06:00:00.000Z' };
  expect(keptClockAt(corrected, at('2026-11-12T06:00:00.000Z')).recoveryReason).toBeNull();
  expect(keptClockAt(corrected, at('2026-11-12T06:00:01.000Z')).recoveryReason).toBe('unusually_long');
});

test('legacy time has no session to recover, even after a day', () => {
  const legacy = {
    ...shift,
    captureModel: 'legacy' as const,
    legacyOpen: true,
    sessionId: null,
    sessionVersion: null,
    recoveryMeasuredFrom: null,
  };
  expect(keptClockAt(legacy, at('2026-11-12T06:00:01.000Z')).recoveryReason).toBeNull();
});
