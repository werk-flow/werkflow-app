import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import { deadlineTick } from './deadline-tick';

const NINE = Date.parse('2026-12-10T09:00:00.000Z');
const TEN = Date.parse('2026-12-10T10:00:00.000Z');

afterEach(() => {
  setSystemTime();
});

/** A tick of `deadlines` and how many refreshes it asked for. */
function counted(deadlines: readonly number[], asked?: Map<number, number>) {
  const state = { refreshes: 0 };
  const tick = deadlineTick(
    deadlines,
    () => {
      state.refreshes += 1;
    },
    asked,
  );
  return { tick, state };
}

describe('a deadline refresh', () => {
  test('asks when the deadline passed and once more, never on every later minute', () => {
    setSystemTime(new Date('2026-12-10T09:01:00.000Z'));
    const { tick, state } = counted([NINE]);
    for (let minute = 0; minute < 5; minute++) tick();
    expect(state.refreshes).toBe(2);
  });

  test('asks nothing before the deadline', () => {
    setSystemTime(new Date('2026-12-10T08:59:00.000Z'));
    const { tick, state } = counted([NINE]);
    tick();
    expect(state.refreshes).toBe(0);
  });

  test('a passed deadline that stays listed keeps no later deadline from asking', () => {
    // An overdue 09:00 callback stays listed, or the 09:00 expiry's refresh failed; 10:00 still asks.
    setSystemTime(new Date('2026-12-10T09:30:00.000Z'));
    const { tick, state } = counted([NINE, TEN]);
    for (let minute = 0; minute < 5; minute++) tick();
    expect(state.refreshes).toBe(2);
    setSystemTime(new Date('2026-12-10T10:00:00.000Z'));
    for (let minute = 0; minute < 5; minute++) tick();
    expect(state.refreshes).toBe(4);
  });

  test('a deadline that asked twice asks no more after the view reads the same deadline again', () => {
    setSystemTime(new Date('2026-12-10T09:30:00.000Z'));
    const asked = new Map<number, number>();
    const first = counted([NINE], asked);
    first.tick();
    first.tick();
    const reread = counted([NINE, TEN], asked);
    reread.tick();
    expect(reread.state.refreshes).toBe(0);
  });
});
