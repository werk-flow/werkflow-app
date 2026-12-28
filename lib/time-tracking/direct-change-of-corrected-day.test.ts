import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const NO_START = 'sequence_clock_out_while_clocked_out';

/** Every case answers: the answer, the minutes of work and break afterwards, and what blocks the month. */
const besideMidnight = (evening: string) => ({
  [`${evening}, the next day's start earlier`]: ['saved', 420, 0],
  [`${evening}, only the next day's job`]: ['saved', 360, 0],
  [`${evening}, a new break on the next day`]: ['saved', 345, 15],
  [`${evening}, the next day's end before its start`]: [NO_START, 360, 0],
});

// docs/features/time-tracking.md, "Calendar edits": the day rules of a direct change hold for the
// time that counts, with the approved corrections applied, and an end at midnight closes its own day.
// A deletion takes nothing the calendar did not show and starts no clock, and a save takes whole breaks.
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
    'move after a missing end': [
      'invalid_input, clock null then null, minutes 120 then 120',
      120,
      0,
      'missing_clock',
    ],
    'move after an added end': ['saved, clock null then null, minutes 210 then 90', 210, 0],
    'delete after an added end': ['deleted, clock null then null, minutes 210 then 90', 90, 0],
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
    'break made work, the block after it deleted': ['stale_version', 360, 0],
    'break made work, the block before it deleted': ['stale_version', 360, 0],
    'break made work, the end of the work after it later': ['saved', 390, 0],
    'break made work, the break of the next day longer': ['saved', 645, 75],
    'break made work, the break of the next day removed': ['saved', 720, 0],
    'missing end added, the start later': ['saved', 180, 0],
    'missing end added, the start after it': [NO_START, 240, 0],
    'missing end added, the break and the start after it later': ['saved', 135, 45],
    'missing end added, only the start after the break later': ['sequence_clock_in_while_open', 150, 30],
    'start before a break corrected and split, the break earlier': [
      'time_correction_multiple_intervals, block_moves_shared_break_end, on the job 239 and 239',
      449,
      30,
    ],
    'start before a break corrected and on another job, the break earlier': [
      'approved, saved, on the job 0 and 0',
      449,
      30,
    ],
    'start before a break corrected and made a call-out, the break earlier': [
      'approved, block_moves_shared_break_end, on the job 239 and 239',
      449,
      30,
    ],
    'the same call-out with an internal break, the break earlier': [
      'approved, saved, on the job 449 and 449',
      449,
      30,
    ],
    'the end moved to midnight': ['saved', 240, 0],
    'the end moved from midnight': ['saved', 180, 0],
    'running work deleted at its break end': ['deleted', 240, 30],
    'running work deleted at its break end, its start corrected': ['deleted', 180, 30],
    'running work deleted at its break end, its start added': ['deleted', 180, 30],
    'a start without an end moved to 07:00': ['saved', 360, 0, 'missing_clock'],
    'a start without an end moved to 11:00': ['saved', 360, 0, 'missing_clock'],
    'a start without an end moved to 12:00': ['entry_minute_taken', 360, 0, 'missing_clock'],
    'a start without an end moved to 13:00': ['start_without_end_moved', 360, 0, 'missing_clock'],
    'a start without an end moved to 05:00': ['sequence_clock_in_while_open', 360, 0, 'missing_clock'],
    'a start without an end moved to 31:00': ['start_without_end_moved', 360, 0, 'missing_clock'],
    'running work deleted after its end was recorded': ['stale_version', 240, 0],
    'running work deleted with an end still to come': ['stale_version', 180, 0],
    'running work deleted with an end still to come at midnight': ['stale_version', 240, 0],
    "today's work deleted after a start without an end": [
      'earlier_block_without_end 08:00, clock null then null',
      240,
      0,
      'missing_clock',
    ],
    'running work deleted after a start without an end': [
      'earlier_block_without_end 08:00, clock 12:00 then 12:00',
      0,
      0,
      'missing_clock',
    ],
    'work deleted between a start without an end and a finished live shift': [
      'earlier_block_without_end 08:00, clock null then null',
      240,
      0,
      'missing_clock',
    ],
    'work deleted between a start without an end and a running live shift': [
      'earlier_block_without_end 08:00, clock 16:00 then 16:00, after the shift null',
      300,
      0,
      'missing_clock',
    ],
    'work deleted after a start that the calendar shows within an earlier block': [
      'earlier_block_without_end 08:00, clock null then null',
      420,
      30,
      'missing_clock',
    ],
    'work deleted after a start without an end that a correction moved': [
      'earlier_block_without_end 09:00, clock null then null',
      180,
      0,
      'missing_clock',
    ],
    'work deleted whose break end starts running work, before a start still to come': [
      'deleted, clock 12:30 then 12:30',
      0,
      0,
      'missing_clock',
    ],
    'running work deleted at its break end, before work still to come': [
      'deleted, clock 12:30 then null',
      300,
      30,
    ],
    'a break removed whose end starts running work, before a start still to come': [
      'invalid_input, clock 12:30 then 12:30',
      240,
      30,
      'missing_clock',
    ],
    'a break removed whose end starts running work that only a correction shows, before a start still to come':
      ['invalid_input, clock null then null', 60, 30, 'missing_clock'],
    'a break removed within running work, before a start still to come': [
      'saved, clock 12:30 then 08:00',
      0,
      0,
      'missing_clock',
    ],
    'work deleted whose break end the clock runs from, before running work that a correction moved there': [
      'invalid_input, clock 12:30 then 12:30',
      240,
      30,
      'missing_clock',
    ],
    'a running break removed and another added': ['saved, clock 16:00 then 12:30', 240, 30, 'missing_clock'],
    'a break removed that ends at midnight with its work, on another job': ['saved', 240, 0],
    'a break removed that ends at midnight with its work, without a job': ['saved', 240, 0],
    "today's start without an end deleted before other work": ['deleted, clock null then null', 240, 0],
    "today's work deleted before running work": ['deleted, clock 12:00 then 12:00', 0, 0, 'missing_clock'],
    'a break removed whose end starts other work': ['invalid_input', 450, 30],
    'a break removed whose end starts running work': ['invalid_input', 240, 30, 'missing_clock'],
    'a break removed before work with its own start': ['saved', 450, 0],
    'a rejected start removed with a save': ['invalid_input, 3 entries', 240, 0],
    'a break removed that the clock-out closed': ['saved', 270, 0],
    'a running break removed': ['saved, clock 08:00', 0, 0, 'missing_clock'],
    'an end made the end of a break': ['sequence_break_end_not_on_break', 180, 0],
    'the job of a corrected start': ['stale_version', 180, 0],
    ...besideMidnight('an end entered at midnight'),
    ...besideMidnight('an end corrected to midnight'),
  });
});
