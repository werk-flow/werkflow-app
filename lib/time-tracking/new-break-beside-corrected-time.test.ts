import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const OUTSIDE_WORK = 'sequence_break_start_not_working';
const LONGER = 'the early block longer';
const ALL_DAY = '5 6 7 8 9 10 11 12 13 14 15 16 17';
const APPROVED = ['approved', 'approved', 'approved'];

/** The hours whose new break each answer was given to. */
const EXPECTED = {
  'nothing corrected': { saved: '5 6 8 9 10 11', [OUTSIDE_WORK]: '7 12 13 14 15 16 17' },
  'start moved': { saved: '5 6 9 10 11', [OUTSIDE_WORK]: '7 8 12 13 14 15 16 17' },
  'own start moved, without a job': { saved: '9 10 11', [OUTSIDE_WORK]: '5 6 7 8 12 13 14 15 16 17' },
  'end moved': { saved: '5 6 8 9 10', [OUTSIDE_WORK]: '7 11 12 13 14 15 16 17' },
  'block moved': { saved: '5 6 13 14 15 16', [OUTSIDE_WORK]: '7 8 9 10 11 12 17' },
  // The recorded start of the moved work would give its job to the work after the break.
  [`block moved, ${LONGER}`]: {
    saved: '5 6 7 13 14 15 16',
    break_in_corrected_time: '8 9 10 11 12',
    [OUTSIDE_WORK]: '17',
  },
  'block deleted': { saved: '5 6', [OUTSIDE_WORK]: '7 8 9 10 11 12 13 14 15 16 17' },
  [`block deleted, ${LONGER}`]: {
    saved: '5 6 7',
    break_in_corrected_time: '8 9 10 11 12',
    [OUTSIDE_WORK]: '13 14 15 16 17',
  },
  'block given to a colleague': { saved: '5 6', [OUTSIDE_WORK]: '7 8 9 10 11 12 13 14 15 16 17' },
  [`block given to a colleague, ${LONGER}`]: {
    saved: '5 6 7',
    break_in_corrected_time: '8 9 10 11 12',
    [OUTSIDE_WORK]: '13 14 15 16 17',
  },
  'block moved to the other job': {
    saved: '5 6',
    break_in_corrected_time: '8 9 10 11',
    [OUTSIDE_WORK]: '7 12 13 14 15 16 17',
  },
  'block made a break': { saved: '5 6', [OUTSIDE_WORK]: '7 8 9 10 11 12 13 14 15 16 17' },
  'block made a drive': {
    saved: '5 6',
    break_in_corrected_time: '8 9 10 11',
    [OUTSIDE_WORK]: '7 12 13 14 15 16 17',
  },
  'missing start added': {
    break_in_corrected_time: '8 9 10 11',
    [OUTSIDE_WORK]: '5 6 7 12 13 14 15 16 17',
  },
  'missing start added as a break': { [OUTSIDE_WORK]: ALL_DAY },
  'missing end added': { saved: '8 9 10 11', [OUTSIDE_WORK]: '5 6 7 12 13 14 15 16 17' },
  'other work added': {
    saved: '5 6',
    break_in_corrected_time: '13 14',
    [OUTSIDE_WORK]: '7 8 9 10 11 12 15 16 17',
  },
  'break moved': {
    saved: '8 9 11 12 13 14 15',
    entry_minute_taken: '10',
    [OUTSIDE_WORK]: '5 6 7 16 17',
  },
};

// docs/features/time-tracking.md, "Calendar edits": a new break only interrupts work that counts, and
// the work after it stays on its job. The fixture compares the week, the Zeitkonto and each job's
// billed hours with the day written down by hand; an answer that breaks one of them starts with WRONG.
test('a new break beside corrected time takes nothing but its own minutes, or is refused', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/new-break-beside-corrected-time.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    saves: EXPECTED,
    // The way to a break in time that a correction gave another job or activity.
    corrected: {
      'block moved to the other job': APPROVED,
      'block made a drive': APPROVED,
      'other work added': APPROVED,
    },
  });
});
