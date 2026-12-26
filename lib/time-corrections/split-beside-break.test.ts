import { beforeAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { z } from '@/lib/zod';
import { breakThatEnds } from './shift-end';

// docs/features/time-tracking.md, "Corrections": live-recorded work splits beside a break as anywhere
// else. No minute moves, and each half can then get another job.
const jobMinutes = z.object({ card: z.number(), billing: z.number() });
const kinds = z.object({ work: z.number(), break: z.number() });
const day = {
  week: kinds,
  zeitkonto: kinds,
  clock: z.object({ presence: z.number(), break: z.number() }),
  blockedBy: z.array(z.string()),
};
const counted = z.object({ ...day, job: jobMinutes, otherJob: jobMinutes });
const secondCorrection = z.object({
  whileItWaits: z.string(),
  secondApproval: z.string(),
  afterTheApproval: z.string(),
  minutesStay: z.boolean(),
  otherJob: jobMinutes,
});
const outputSchema = z.object({
  results: z.record(
    z.string(),
    z.object({
      offered: z.boolean(),
      stored: z.array(z.string()),
      pendingDifference: z.number(),
      before: counted,
      after: counted,
      halves: z.array(
        z.object({
          from: z.string(),
          otherJob: jobMinutes,
          left: jobMinutes,
          day: z.object(day),
          dayBefore: z.object(day),
        }),
      ),
      newBlocks: z.number(),
    }),
  ),
  running: z.record(z.string(), z.array(counted)),
  threeParts: z.object({
    offered: z.boolean(),
    before: counted,
    after: counted,
    otherJob: jobMinutes,
    week: kinds,
    zeitkonto: kinds,
  }),
  breakAfterSplit: z.record(z.string(), z.unknown()),
  breakMovedWhileSplitWaits: z.record(z.string(), z.unknown()),
  twoCorrections: z.object({ split: secondCorrection, job: secondCorrection }),
  refusals: z.record(z.string(), z.string()),
  otherWays: z.object({ unread: z.string(), phone: z.string(), stored: z.array(z.string()) }),
});

let output: z.infer<typeof outputSchema>;
beforeAll(async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-split-beside-break.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  output = outputSchema.parse(JSON.parse(stdout));
});

const both = (minutes: number) => ({ card: minutes, billing: minutes });

describe('A split of live-recorded work beside a break', () => {
  test('is offered and changes no minute in the week, the Zeitkonto, the clock and the job', () => {
    for (const [name, result] of Object.entries(output.results)) {
      expect(result.after, name).toEqual(result.before);
      expect(result, name).toMatchObject({ offered: true, pendingDifference: 0, newBlocks: 1 });
    }
  });

  test('adds the split time only, so the break keeps the boundary that it holds', () => {
    expect(Object.entries(output.results).map(([name, { stored }]) => [name, ...stored])).toEqual([
      ['before a break', '08:00 clock_in', '10:00 clock_out', '10:00 clock_in'],
      ['between two breaks', '12:30 break_end', '13:00 clock_out', '13:00 clock_in'],
      ['after the last break', '14:30 break_end', '15:00 clock_out', '15:00 clock_in', '16:00 clock_out'],
      ['after a switch, before a break', '10:00 clock_in', '11:00 clock_out', '11:00 clock_in'],
      [
        'after a break, before a switch',
        '11:00 break_end',
        '12:00 clock_out',
        '12:00 clock_in',
        '14:00 clock_out',
      ],
      ['before a break that became work', '08:00 clock_in', '10:00 clock_out', '10:00 clock_in'],
      ['after a break that became work', '12:30 break_end', '13:00 clock_out', '13:00 clock_in'],
      ['before a break that now starts later', '08:00 clock_in', '12:10 clock_out', '12:10 clock_in'],
      ['before a break that now starts earlier', '08:00 clock_in', '10:00 clock_out', '10:00 clock_in'],
      [
        'with an end of its own, before a shift that starts with a break',
        '06:00 clock_in',
        '06:30 clock_out',
        '06:30 clock_in',
        '07:00 clock_out',
      ],
      ['over a refused entry, before a break', '08:00 clock_in', '10:00 clock_out', '10:00 clock_in'],
      [
        'beside the time of a colleague, before a break',
        '08:00 clock_in',
        '11:00 clock_out',
        '11:00 clock_in',
      ],
      [
        'over midnight to a break, on the first day',
        '20:00 clock_in',
        '22:00 clock_out',
        '22:00 clock_in',
        '+00:00 clock_out',
        '+00:00 clock_in',
      ],
      [
        'over midnight to a break, on the second day',
        '20:00 clock_in',
        '+00:00 clock_out',
        '+00:00 clock_in',
        '+01:00 clock_out',
        '+01:00 clock_in',
      ],
      [
        'from a break over midnight',
        '22:00 break_end',
        '23:00 clock_out',
        '23:00 clock_in',
        '+00:00 clock_out',
        '+00:00 clock_in',
        '+06:00 clock_out',
      ],
      ['before a break over midnight', '20:00 clock_in', '22:00 clock_out', '22:00 clock_in'],
    ]);
  });

  test('lets each half get another job, which takes the minutes of that half and no others', () => {
    // Over midnight a correction names the part of one day.
    const minutes = Object.entries(output.results).map(([name, { halves }]) => {
      for (const half of halves) {
        expect(half.day, `${name}, ${half.from}`).toEqual(half.dayBefore);
        expect(half.left, `${name}, ${half.from}`).toEqual(half.otherJob);
        expect(half.otherJob, `${name}, ${half.from}`).toEqual(both(half.otherJob.card));
      }
      return [name, ...halves.map(({ otherJob }) => otherJob.card)];
    });
    expect(minutes).toEqual([
      ['before a break', 120, 120],
      ['between two breaks', 30, 60],
      ['after the last break', 30, 60],
      ['after a switch, before a break', 60, 60],
      ['after a break, before a switch', 60, 120],
      ['before a break that became work', 120, 120],
      ['after a break that became work', 30, 60],
      ['before a break that now starts later', 250, 5],
      ['before a break that now starts earlier', 120, 90],
      ['with an end of its own, before a shift that starts with a break', 30, 30],
      ['over a refused entry, before a break', 120, 120],
      ['beside the time of a colleague, before a break', 180, 60],
      ['over midnight to a break, on the first day', 120, 120],
      ['over midnight to a break, on the second day', 240, 60],
      ['from a break over midnight', 60, 60],
      ['before a break over midnight', 120, 90],
    ]);
  });

  test('of finished work in a shift that still runs leaves the day as it is after the clock-out', () => {
    for (const [name, [unsplit, split]] of Object.entries(output.running))
      expect(split, name).toEqual(unsplit);
    expect(Object.values(output.running).map(([unsplit]) => unsplit?.zeitkonto)).toEqual([
      { work: 240, break: 240 },
      { work: 450, break: 30 },
    ]);
  });

  test('can be split again, so that three jobs share one morning', () => {
    const { offered, before, after, otherJob, week, zeitkonto } = output.threeParts;
    expect(offered).toBe(true);
    expect(after).toEqual(before);
    expect({ otherJob, week, zeitkonto }).toEqual({
      otherJob: both(60),
      week: before.week,
      zeitkonto: before.zeitkonto,
    });
  });

  test('leaves the break beside it open to its own corrections, up to the split time', () => {
    expect(output.breakAfterSplit).toEqual({
      'starts later': ['approved', 435],
      'starts before the split time': ['correction_timeline_conflict', 420],
      'was work': ['approved', 450],
    });
  });

  test('that waits is refused and stores nothing once the break starts before the split time', () => {
    expect(output.breakMovedWhileSplitWaits).toEqual({
      answer: 'correction_timeline_conflict',
      storesNothing: true,
      status: 'submitted',
      // 150 minutes less than the day's 420: the break took them.
      work: 270,
    });
  });

  test('and a new job for the same whole activity exclude each other: the first approval counts', () => {
    expect(output.twoCorrections).toEqual({
      split: {
        whileItWaits: 'time_correction_already_open',
        secondApproval: 'correction_timeline_conflict',
        afterTheApproval: 'correction_timeline_conflict',
        minutesStay: true,
        otherJob: both(0),
      },
      job: {
        whileItWaits: 'time_correction_already_open',
        secondApproval: 'correction_timeline_conflict',
        afterTheApproval: 'time_correction_stale_source',
        minutesStay: true,
        otherJob: both(240),
      },
    });
  });

  test('stays refused outside the activity, with other bounds, for the break itself and for time that runs', () => {
    expect(output.refusals).toEqual({
      'a time in the break': 'time_correction_split_keeps_session_bounds',
      'an end after the break': 'time_correction_split_keeps_session_bounds',
      'an earlier end': 'time_correction_split_keeps_session_bounds',
      'the break itself': 'activity_context_required',
      'a deletion of one half': 'time_correction_multiple_intervals',
      'a deletion of the half after a break': 'time_correction_multiple_intervals',
      'work that runs': 'calendar_incomplete_source',
    });
  });

  test('works from the phone too, and waits when the recorded day cannot be read', () => {
    expect(output.otherWays).toEqual({
      unread: 'correction_timeline_unavailable',
      phone: 'accepted',
      stored: ['08:00 clock_in', '10:00 clock_out', '10:00 clock_in'],
    });
  });
});

test('work that misses its end does not end at a break of the next day', () => {
  const start = { entryType: 'clock_in', timestamp: '2026-11-04T07:00:00.000Z' } as const;
  const breakOn = (day: string) => ({ entryType: 'break_start', timestamp: `${day}T11:00:00.000Z` }) as const;
  const [sameDay, nextDay] = [breakOn('2026-11-04'), breakOn('2026-11-05')];
  expect(breakThatEnds([start, sameDay], start)).toBe(sameDay);
  expect(breakThatEnds([start, nextDay], start)).toBeUndefined();
});
