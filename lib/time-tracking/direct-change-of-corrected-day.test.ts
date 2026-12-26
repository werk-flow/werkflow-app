import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const NO_START = 'sequence_clock_out_while_clocked_out';

/** Every case answers: the answer, the minutes of work and break afterwards, and what blocks the month. */
const besideMidnight = (evening: string) => ({
  [`${evening}, the next day's start earlier`]: ['saved', 420, 0],
  [`${evening}, only the next day's job`]: ['saved', 360, 0],
  [`${evening}, only the next day's job, of one entry`]: ['saved', 360, 0],
  [`${evening}, a new break on the next day`]: ['saved', 345, 15],
  [`${evening}, the next day's end before its start`]: [NO_START, 360, 0],
});

// docs/features/time-tracking.md, "Calendar edits": the day rules of a direct change hold for the
// time that counts, with the approved corrections applied, and an end at midnight closes its own day.
test('a direct change is checked against the time that counts, and loses none of it', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/direct-change-of-corrected-day.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    'start corrected, the end earlier': ['saved', 120, 0],
    'start corrected, the end before it': [NO_START, 180, 0],
    'start corrected, the end on it': [NO_START, 180, 0],
    'start corrected, saved with the block': ['stale_version', 180, 0],
    'end corrected, the start on it': [NO_START, 180, 0],
    'later work moved, other work in its old place': ['saved', 360, 0],
    'later work moved, other work up to it': ['saved', 360, 0],
    'later work moved, other work on it': ['overlapping_time_block', 360, 0],
    'later work moved, other work in its old place made longer, over clocked work': [
      'overlapping_time_block',
      510,
      0,
    ],
    'later work moved, other work in its old place made longer, up to clocked work': ['saved', 570, 0],
    'later work moved, other work that ends before it starts': [NO_START, 360, 0],
    'later work deleted, other work in its place': ['saved', 120, 0],
    'later work given to a colleague, other work in its place': ['saved', 120, 0],
    'break moved, a new one in its old place': ['saved', 440, 40],
    'break moved, a new one in it': ['sequence_break_start_not_working', 450, 30],
    'break made work and moved, a new one in it': ['sequence_break_start_not_working', 360, 0],
    'break made work, a new one after it': ['saved', 345, 15],
    'break made work, other work in it': ['overlapping_time_block', 420, 0],
    'break made work, the work after it later': ['break_in_corrected_time', 360, 0],
    'break made work, its end removed': ['break_in_corrected_time', 360, 0],
    'break made work, the end of the work after it later': ['saved', 390, 0],
    'break made work, the break of the next day longer': ['saved', 645, 75],
    'break made work, the break of the next day removed': ['saved', 720, 0],
    'missing end added, the start later': ['saved', 180, 0],
    'missing end added, the start after it': [NO_START, 240, 0],
    'missing end added, the break and the start after it later': ['saved', 135, 45],
    'missing end added, only the start after the break later': ['sequence_clock_in_while_open', 150, 30],
    'start before a break corrected and split, the break earlier': [
      'time_correction_multiple_intervals, saved, on the job 59 and 59',
      449,
      30,
    ],
    'start before a break corrected and on another job, the break earlier': [
      'approved, saved, on the job 0 and 0',
      449,
      30,
    ],
    'start before a break corrected and made a call-out, the break earlier': [
      'approved, saved, on the job 59 and 59',
      449,
      30,
    ],
    'the end moved to midnight': ['saved', 240, 0],
    'the end moved from midnight': ['saved', 180, 0],
    'running work deleted at its break end': ['saved', 240, 30],
    'running work deleted at its break end, its start corrected': ['saved', 180, 30],
    'running work deleted at its break end, its start added': ['saved', 180, 30],
    'an end made the end of a break': ['sequence_break_end_not_on_break', 180, 0],
    'the job of a corrected start': ['stale_version', 180, 0],
    ...besideMidnight('an end entered at midnight'),
    ...besideMidnight('an end corrected to midnight'),
  });
});
