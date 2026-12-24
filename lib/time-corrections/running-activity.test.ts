import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md: a correction of an activity that still runs, approved before
// the clock-out, counts the corrected start and the recorded end, in the week, the Zeitkonto and the
// clock. The running clock shows the corrected start and counts from it, so a clock-out changes no
// minute. A correction that would stop the activity is refused.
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
  /** The clock just before a clock-out, which keeps those minutes: when the shift and the activity began. */
  const runs = (presence: number, shiftSince: string, since: string) => ({
    presence,
    shiftSince,
    since,
    after: presence,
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
      'an earlier start before midnight, and then an earlier end that evening': counted(450, 0, lastDay(240)),
      'an earlier start before midnight, and then the end': counted(540, 0, lastDay(270)),
      'an earlier start before midnight, and then that evening split between two jobs': counted(
        510,
        0,
        lastDay(240),
      ),
      'an earlier start, and then no work before the last job': counted(210, 0),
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
    running: {
      'an earlier start': [runs(471, '07:30', '07:30')],
      'an earlier start, filed on the phone': [runs(471, '07:30', '07:30')],
      'an earlier end of the break before': [runs(441, '08:00', '12:15')],
      'an earlier start, corrected twice': [runs(486, '07:15', '07:15')],
      'an earlier start, and then no such work at all': [runs(471, '07:30', '07:30')],
      'an earlier start, and then the end': [runs(471, '07:30', '07:30')],
      'a second correction filed before the clock-out and approved after it': [runs(471, '07:30', '07:30')],
      'an earlier start, then breaks and work again': [runs(471, '07:30', '12:30')],
      'a running break that ends the shift': [{ ...runs(270, '08:00', '11:50'), breakSince: '11:50' }],
      'an earlier start before midnight': [runs(240, '19:30', '19:30')],
      'an earlier start, corrected after midnight': [runs(240, '19:30', '19:30')],
      'an earlier start before midnight, and then no work that evening': [runs(240, '00:00', '00:00')],
      'an earlier start before midnight, and then an earlier end that evening': [runs(240, '00:00', '00:00')],
      'an earlier start before midnight, and then the end': [runs(240, '19:30', '19:30')],
      'an earlier start before midnight, and then that evening split between two jobs': [
        runs(240, '19:30', '21:00'),
      ],
      'an earlier start, and then no work before the last job': [runs(210, '10:00', '10:00')],
      'work that was a break': [runs(441, '08:00', '12:30')],
      'work before midnight that was a break': [{ ...runs(60, '20:00', '23:30'), breakSince: '23:30' }],
      'a corrected start on both days': [runs(471, '07:30', '07:30'), runs(270, '07:30', '07:30')],
      // The clock keeps counting work whose deletion was approved while it ran.
      'work deleted while it ran, before this rule, and a corrected start on the next day': [
        { ...runs(471, '07:00', '08:00'), after: 30 },
        runs(270, '07:30', '07:30'),
      ],
      'a start alone, added, and a corrected start on the next day': [
        runs(120, '08:00', '08:00'),
        runs(270, '07:30', '07:30'),
      ],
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
