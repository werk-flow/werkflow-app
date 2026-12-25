import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md: a correction of an activity that still runs, approved before
// the clock-out, counts the corrected start and the recorded end, in the week, the Zeitkonto and the
// clock. A correction that would stop the activity is refused.
test('a running activity keeps its later clock-out after an approved correction', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-running-activity.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  // The clock shows the day it is read on: its presence, breaks included.
  const counted = (
    work: number,
    pause: number,
    today = { presence: work + pause, break: pause },
    blockedBy: string[] = [],
  ) => ({
    week: { work, break: pause },
    zeitkonto: { work, break: pause },
    clock: today,
    blockedBy,
  });
  const lastDay = (presence: number) => ({ presence, break: 0 });
  const stopped = { web: 'correction_ends_running_time', phone: 'invalid' };
  expect(JSON.parse(stdout)).toEqual({
    counts: {
      'an earlier start': counted(471, 0),
      'an earlier start, filed on the phone': counted(471, 0),
      'an earlier end of the break before': counted(426, 15),
      'an earlier start, corrected twice': counted(486, 0),
      'an earlier start, and then no such work at all': counted(0, 0),
      'an earlier start, and then the end': counted(501, 0),
      'a second correction filed before the clock-out and approved after it': counted(486, 0),
      'an earlier start, then breaks and work again': counted(441, 30),
      'a running break that ends the shift': counted(230, 40),
      'an earlier start before midnight': counted(510, 0, lastDay(240)),
      'an earlier start, corrected after midnight': counted(510, 0, lastDay(240)),
      'an earlier start before midnight, and then no work that evening': counted(240, 0),
      'an earlier start before midnight, and then the end': counted(540, 0, lastDay(270)),
      'work that was a break': counted(411, 30),
      'work before midnight that was a break': counted(210, 90, { presence: 60, break: 60 }),
      'a corrected start on both days': counted(741, 0, lastDay(270)),
      // The open break of the first day has no end: it blocks, and never runs on into the next day.
      'work deleted while it ran, before this rule, and a corrected start on the next day': counted(
        300,
        0,
        lastDay(270),
        ['missing_clock'],
      ),
      'a start alone, added, and a corrected start on the next day': counted(390, 0, lastDay(270), [
        'missing_clock',
      ]),
    },
    nextDay: [
      ['clock_in', 'break'],
      ['clock_out', 'break'],
    ],
    refusals: {
      'a deletion': stopped,
      // Time that still runs has no end to keep, so the split itself is refused.
      'a split': { web: 'calendar_incomplete_source', phone: 'invalid' },
      'another person': { web: 'correction_ends_running_time' },
      'a start before the work before it': { web: 'correction_timeline_conflict', phone: 'version_conflict' },
      'a deletion of work that starts now': stopped,
      'a start over midnight of work that starts now': {
        web: 'correction_crosses_midnight',
        phone: 'invalid',
      },
      'a start before the midnight it was recorded at': {
        web: 'correction_crosses_midnight',
        phone: 'invalid',
      },
      'a stored deletion without a time': { approval: 'correction_timeline_conflict' },
      'a stored deletion': { approval: 'correction_ends_running_time' },
    },
  });
});
