import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const OUTSIDE = 'sequence_break_start_not_working';
const OVERLAP = 'overlapping_time_block';
const IN_CORRECTED = 'break_in_corrected_time';
const APPROVED = ['approved', 'approved', 'approved'];

/** What a new break at 06:10, 09:10, 14:10 and 17:10 answers. */
const EXPECTED = {
  // A break after the other work would stretch the work without an end over it.
  'work without an end before an earlier start': [OUTSIDE, 'saved', OVERLAP, OVERLAP],
  'block moved': ['saved', OUTSIDE, 'saved', OUTSIDE],
  // The recorded start of the moved work would give its job to the work after the break.
  'block moved, the early block longer': ['saved', IN_CORRECTED, 'saved', OUTSIDE],
  'block moved to the other job': ['saved', IN_CORRECTED, OUTSIDE, OUTSIDE],
  'block made a break': ['saved', OUTSIDE, OUTSIDE, OUTSIDE],
  'block made a drive': ['saved', IN_CORRECTED, OUTSIDE, OUTSIDE],
  'missing start added': [OUTSIDE, IN_CORRECTED, OUTSIDE, OUTSIDE],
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
    },
  });
});
