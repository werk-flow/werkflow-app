import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import fc from 'fast-check';

// docs/features/time-tracking.md: „Eingestempelt seit“ shows since when the time has run without a gap,
// as the week shows it with the approved corrections. The fixture also draws random shifts, over
// midnight and the clock changes, and compares the clock with the week's own read of each.
test('the clock names the start of the time that the week shows without a gap', async () => {
  const { seed, numRuns } = fc.readConfigureGlobal();
  const child = Bun.spawn(
    [
      process.execPath,
      resolve(import.meta.dir, '../testing/fixtures/time-correction-shift-start.ts'),
      String(seed),
      String(numRuns),
    ],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    'an earlier start': '11-04 07:30',
    'a later start': '11-04 08:30',
    'a later start two minutes ahead': '11-04 10:02',
    'an earlier start, then a break and work again': '11-04 07:30',
    'two activities that both start later': '11-04 09:00',
    'a gap between the evening and a break at midnight': '11-05 00:00',
    'a deleted activity beside one that became a break': '11-04 10:00',
    'work without any time after a break': '11-04 12:00',
    'a break without any time, and work that then started later': '11-04 10:30',
    'an evening corrected after midnight': '11-04 19:30',
    'an evening of work that became a break, over midnight': '11-04 20:00',
    'an hour added before the start': '11-04 07:00',
    'a gap in the second of two nights': '11-04 20:00',
    'a break read in the instant it starts': '11-04 08:00',
    'a start moved to midnight, read the night after': '11-04 00:00',
    'a shift that nobody ended for two nights': '11-04 20:00',
  });
});
