import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md, "Corrections over midnight": the entries that a live night shift has
// at 00:00 are its own. A correction of one changes that one, and one that keeps its time changes
// nothing. The fixture files each correction as the history's dialog does and approves it.
test('a correction of the entries at 00:00 keeps the rest of the night', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-midnight-entry.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  // 20:00 to 04:00 without a break. A `+` marks the next day.
  const shift = (work: number, ...entries: string[]) => ({ work, break: 0, entries });
  const wholeNight = shift(480, '20:00 clock_in', '+00:00 clock_out', '+00:00 clock_in', '+04:00 clock_out');
  const nightWithBreak = (work: number, pause: number, until: string) => ({
    work,
    break: pause,
    entries: [
      '20:00 clock_in',
      '23:30 break_start',
      '+00:00 break_end',
      '+00:00 clock_out',
      '+00:00 clock_in',
      '+00:00 break_start',
      `${until} break_end`,
      '+04:00 clock_out',
    ],
  });
  const stale = 'time_correction_stale_source';
  expect(JSON.parse(stdout)).toEqual({
    // The time that the dialog sends with another field stays, and the field changes for the whole night.
    'another job from the end at 00:00': { ...wholeNight, activities: ['work Bad'] },
    'another activity from the start at 00:00': { ...wholeNight, activities: ['callout'] },
    // An approval applies what the request stored, and never reads the opened entry again.
    'a request that waited before this rule': shift(240, '20:00 clock_in', '+00:00 clock_out'),
    'the end at 00:00 stays': wholeNight,
    'the start at 00:00 stays': wholeNight,
    'the end at 00:00 moves to 23:30': shift(210, '20:00 clock_in', '23:30 clock_out'),
    'the start at 00:00 moves to 00:30': shift(
      450,
      '20:00 clock_in',
      '+00:00 clock_out',
      '+00:30 clock_in',
      '+04:00 clock_out',
    ),
    // It would lie inside the evening, which it does not change.
    'the start at 00:00 moves to 23:30': 'invalid_time_order',
    'the last end moves to 00:00': shift(240, '20:00 clock_in', '+00:00 clock_out'),
    'the first start moves to 21:00': shift(
      420,
      '21:00 clock_in',
      '+00:00 clock_out',
      '+00:00 clock_in',
      '+04:00 clock_out',
    ),
    'the end of the break at 00:00 stays': nightWithBreak(420, 60, '+00:30'),
    'the end of the break at 00:30 moves to 00:40': nightWithBreak(410, 70, '+00:40'),
    // Without the opened entry's time, 00:00 may mean this entry or a new end of the whole night.
    'an old page keeps the end at 00:00': stale,
    'an old page keeps the start at 00:00': stale,
    'an old page keeps the last end': wholeNight,
    'an old page moves the last end to 03:00': shift(
      420,
      '20:00 clock_in',
      '+00:00 clock_out',
      '+00:00 clock_in',
      '+03:00 clock_out',
    ),
    'the opened entry has another time now': stale,
    // The dialog opens with the captured time, and the request names the end that the server recorded.
    'an end captured at 00:00 and sent late': shift(240, '20:00 clock_in', '+00:00 clock_out'),
    'an end captured at 02:00 and sent late': shift(
      360,
      '20:00 clock_in',
      '+00:00 clock_out',
      '+00:00 clock_in',
      '+02:00 clock_out',
    ),
    'the phone keeps the end at 00:00': wholeNight,
  });
});
