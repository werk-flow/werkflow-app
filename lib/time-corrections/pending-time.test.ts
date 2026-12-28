import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md, "Correction lifecycle": „Vorgemerkte Zeit“ says how much the approved
// time changes once everything that waits is approved. The fixture files the corrections, reads the
// overview, approves them and compares the week, the Zeitkonto and the clock before and after. An entry
// by hand waits beside accepted time.
test('„Vorgemerkte Zeit“ says what the approval changes', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-pending-time.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  const by = (minutes: number, count = 1) => ({
    preview: minutes,
    count,
    week: minutes,
    zeitkonto: minutes,
    clock: minutes,
  });
  // The clock counts the presence, breaks included; the week and the Zeitkonto here count the work.
  const withBreak = (minutes: number, clock: number) => ({ ...by(minutes), clock });
  const waitingStart = { preview: 0, submissionCount: 1, days: ['2026-11-04'] };
  const fridayEnd = (work: number) => ({
    preview: [0, work],
    week: work,
    zeitkonto: 0,
    blocked: ['missing_clock', 'pending_time'],
  });
  expect(JSON.parse(stdout)).toEqual({
    corrections: {
      'the first work starts later': by(-30),
      'the first work becomes a break': withBreak(-60, 0),
      'the break starts earlier': withBreak(-15, 0),
      'the last work starts later': withBreak(-15, 0),
      'the first of two jobs starts later': by(-30),
      'the work after a break that became work starts later': by(0),
      'two corrections of one shift wait together': { ...by(-45, 2), clock: -30 },
      // Running time counts in the live clock, and in the week and the Zeitkonto once it has ended.
      'the work that still runs starts earlier': { ...by(30), week: 0, zeitkonto: 0 },
      'the work that still runs becomes a break': { ...by(-120), week: 0, zeitkonto: 0, clock: 0 },
      'one of two trips with odd seconds is deleted': by(-30),
      'one of two shifts with odd seconds is deleted': { ...by(-60), clock: 0 },
    },
    friday: [fridayEnd(240), fridayEnd(300)],
    handOvers: {
      overnight: {
        preview: [120, 120],
        approval: 'approved',
        work: [120, 120],
        blocked: ['missing_clock'],
      },
      sameDay: {
        preview: [180, 120],
        approval: 'correction_timeline_conflict',
        work: [180, 180],
        blocked: ['pending_correction'],
      },
    },
    entries: {
      'the end two days later lies outside the preview': waitingStart,
      'the clock ended older time the next day': waitingStart,
      'a live session lies between an older start and the next day’s end': waitingStart,
      'a start by hand beside a correction of an earlier employee record': {
        preview: 90,
        submissionCount: 1,
        days: ['2026-11-04'],
      },
      'an end by hand of a person whose access ended, after a corrected start': {
        preview: 180,
        submissionCount: 1,
        days: ['2026-11-04'],
      },
      // Neither half of an older night ends time on the other day.
      'the start of a night whose end is accepted': waitingStart,
      'the end of a night whose start is accepted': {
        preview: 0,
        submissionCount: 1,
        days: ['2026-11-05'],
      },
    },
  });
});
