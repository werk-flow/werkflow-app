import { expect, test } from 'bun:test';
import { CLOCKED_OUT, WORKING } from './fixtures/clock-state';
import { todayTotalMs } from './today-total';

const MINUTE = 60_000;

test('a running activity counts on from what the day already holds', () => {
  const clock = { ...WORKING, todayMinutes: 90, statusStartedAt: '2026-11-11T08:00:00.000Z' };
  expect(todayTotalMs(clock, new Date('2026-11-11T08:30:10.000Z'))).toBe(120 * MINUTE + 10_000);
});

test('an ended clock stands still', () => {
  const clock = { ...CLOCKED_OUT, todayMinutes: 90 };
  expect(todayTotalMs(clock, new Date('2026-11-11T18:00:00.000Z'))).toBe(90 * MINUTE);
});

test('a shift over midnight counts for today from the Berlin midnight', () => {
  // 20:00 in Berlin, and what the clock held of that day.
  const clock = {
    ...WORKING,
    todayMinutes: 45,
    statusStartedAt: '2026-11-11T19:00:00.000Z',
    fetchedAt: '2026-11-11T19:30:00.000Z',
  };
  // 00:30 in Berlin.
  expect(todayTotalMs(clock, new Date('2026-11-11T23:30:00.000Z'))).toBe(30 * MINUTE);
});

test('the time of yesterday is not today’s, also when nothing runs', () => {
  const clock = { ...CLOCKED_OUT, todayMinutes: 480, fetchedAt: '2026-11-11T16:00:00.000Z' };
  expect(todayTotalMs(clock, new Date('2026-11-12T05:00:00.000Z'))).toBe(0);
});

test('a phone whose clock is a little behind never counts below what is recorded', () => {
  const clock = { ...WORKING, todayMinutes: 10, statusStartedAt: '2026-11-11T08:00:00.000Z' };
  expect(todayTotalMs(clock, new Date('2026-11-11T07:59:58.000Z'))).toBe(10 * MINUTE);
});
