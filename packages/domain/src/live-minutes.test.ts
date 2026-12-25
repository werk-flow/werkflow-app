import { describe, expect, test } from 'bun:test';

import { liveMinutes, todayRunningSince } from './live-minutes';

describe('liveMinutes', () => {
  const nowMs = Date.parse('2026-09-03T10:30:00.000Z');

  test('adds the minutes a running status has added since it started', () => {
    expect(liveMinutes(120, '2026-09-03T10:00:00.000Z', nowMs)).toBe(150);
    expect(liveMinutes(0, '2026-09-03T10:29:30.000Z', nowMs)).toBe(0.5);
  });

  test('adds nothing when nothing runs, the start is unreadable or lies ahead of the clock', () => {
    expect(liveMinutes(120, null, nowMs)).toBe(120);
    expect(liveMinutes(120, 'kein Zeitpunkt', nowMs)).toBe(120);
    expect(liveMinutes(120, '2026-09-03T10:31:00.000Z', nowMs)).toBe(120);
  });
});

describe('todayRunningSince', () => {
  // 31.10.2026 10:00 in Berlin (winter time); its midnight is 30.10. 23:00 UTC.
  const now = Date.parse('2026-10-31T09:00:00.000Z');

  test('counts an activity that began before midnight from midnight', () => {
    expect(todayRunningSince('2026-10-30T20:00:00.000Z', now)).toBe('2026-10-30T23:00:00.000Z');
  });

  test('keeps a start of today, nothing running, and an unreadable start', () => {
    expect(todayRunningSince('2026-10-31T06:00:00.000Z', now)).toBe('2026-10-31T06:00:00.000Z');
    expect(todayRunningSince(null, now)).toBeNull();
    expect(todayRunningSince('not a time', now)).toBe('not a time');
  });
});
