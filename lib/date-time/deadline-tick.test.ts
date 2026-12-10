import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import { deadlineTick } from './deadline-tick';

const DEADLINE = Date.parse('2026-12-10T09:00:00.000Z');

afterEach(() => {
  setSystemTime();
});

describe('a deadline refresh', () => {
  test('asks when the deadline passed and once more, never on every later minute', () => {
    setSystemTime(new Date('2026-12-10T09:01:00.000Z'));
    let refreshes = 0;
    const tick = deadlineTick(DEADLINE, () => {
      refreshes += 1;
    });
    for (let minute = 0; minute < 5; minute++) tick();
    expect(refreshes).toBe(2);
  });

  test('asks nothing before the deadline', () => {
    setSystemTime(new Date('2026-12-10T08:59:00.000Z'));
    let refreshes = 0;
    const tick = deadlineTick(DEADLINE, () => {
      refreshes += 1;
    });
    tick();
    expect(refreshes).toBe(0);
  });
});
