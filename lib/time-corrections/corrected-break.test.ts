import { beforeAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { z } from '@/lib/zod';

// docs/features/time-tracking.md, "Corrections": a recorded break that a correction made work or a
// call-out counts as that everywhere, and can be corrected further.
const counted = z.object({ work: z.number(), break: z.number() });
const dayMinutes = { week: counted, zeitkonto: counted, blockedBy: z.array(z.string()) };
const correctedDay = z.object({ recorded: z.object(dayMinutes), corrected: z.object(dayMinutes) });
const outputSchema = z.object({
  results: z.record(
    z.string(),
    z.object({
      answer: z.string(),
      ...dayMinutes,
      clock: z.object({ presence: z.number(), break: z.number() }),
      calendar: z.array(z.string()),
      job: z.object({ card: z.number(), billing: z.number() }),
      entries: z.array(z.string()),
    }),
  ),
  history: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
  calendar: z.array(z.string()),
  jobForCorrectedBreak: z.string(),
  closedBefore: z.record(z.string(), z.unknown()),
  olderDay: correctedDay,
  olderClockIns: z.array(correctedDay),
  olderBreakOnAJob: z.record(z.string(), z.unknown()),
  undecided: z.object({ different: z.array(z.string()), zeitkonto: z.array(z.string()) }),
  noWorkBetweenBreaks: z.object({
    ...dayMinutes,
    calendar: z.array(z.string()),
    entries: z.array(z.string()),
  }),
  blockMovedOntoIt: z.record(z.string(), z.unknown()),
  realBreakInside: z.record(z.string(), z.unknown()),
  whileItRuns: z.record(z.string(), z.record(z.string(), z.unknown())),
  pendingEndOfOlderBreak: z.array(z.string()),
});

let output: z.infer<typeof outputSchema>;
beforeAll(async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-corrected-break.ts')],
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

describe('A recorded break that a correction made work', () => {
  test('counts as work in the week, the Zeitkonto and the clock, and no minute is lost or counted twice', () => {
    const minutes = Object.entries(output.results).map(([name, result]) => {
      expect(result, name).toMatchObject({ answer: 'approved', zeitkonto: result.week, blockedBy: [] });
      return [name, result.week.work, result.week.break, result.clock.presence, result.clock.break];
    });
    expect(minutes).toEqual([
      ['in the middle', 360, 0, 360, 0],
      ['in the middle, as a call-out', 360, 0, 360, 0],
      ['between two parts of the job', 360, 0, 360, 0],
      ['at the end', 300, 0, 300, 0],
      ['at the start', 300, 0, 300, 0],
      ['one of two', 330, 30, 360, 30],
      ['both of two', 360, 0, 360, 0],
      // The clock counts the day it is read on.
      ['over midnight', 360, 0, 120, 0],
      ['while it ran, then work', 360, 0, 360, 0],
      ['while it ran, then the end', 300, 0, 300, 0],
      ['while it ran, then a real break', 330, 30, 360, 30],
    ]);
  });

  test('is an activity of its own in the week and the calendar, and no time of the job beside it', () => {
    const shown = (name: string) => {
      const { calendar, job, entries } = output.results[name] ?? {};
      return { calendar, job, entries };
    };
    expect(shown('in the middle, as a call-out')).toEqual({
      calendar: ['08:00–12:00 work', '12:00–13:00 work', '13:00–14:00 work'],
      job: { card: 60, billing: 60 },
      entries: [
        '08:00 clock_in work',
        '12:00 clock_out work',
        '12:00 clock_in callout',
        '13:00 clock_out callout',
        '13:00 clock_in work on the job',
        '14:00 clock_out work on the job',
      ],
    });
    expect(shown('between two parts of the job').job).toEqual({ card: 300, billing: 300 });
    // The person paused again right after it: without a boundary of its own, the first hour would be a break.
    expect(shown('while it ran, then a real break')).toMatchObject({
      calendar: ['08:00–12:00 work', '12:00–14:00 work break work'],
      entries: [
        '08:00 clock_in work',
        '12:00 clock_out work',
        '12:00 clock_in work',
        '13:00 break_start break',
        '13:30 break_end work',
        '14:00 clock_out work',
      ],
    });
  });

  test('is corrected further where the person sees its time, and so is the time beside it', () => {
    const day = (start: string, end: string, last = '14:00') => [
      '08:00 clock_in work',
      `${start} clock_out work`,
      `${start} clock_in work`,
      `${end} clock_out work`,
      `${end} clock_in work on the job`,
      `${last} clock_out work on the job`,
    ];
    expect(output.history).toEqual({
      'the end of the work before it': day('12:15', '13:00'),
      'its start': day('12:15', '13:00'),
      'its end': day('12:00', '12:45'),
      'the start of the work after it': day('12:00', '13:15'),
      'the end of the work after it': day('12:00', '13:00', '14:15'),
    });
  });

  // Its blocks share their boundaries, as those of any shift with a break before another job.
  test('leaves no block that the calendar can move alone', () => {
    expect(output.calendar).toEqual([
      'calendar_incomplete_source',
      'calendar_incomplete_source',
      'correction_timeline_conflict',
    ]);
  });

  // The first correction stores the start alone, and the server changes only an activity it knows whole.
  test('takes no job by a second correction', () => {
    expect(output.jobForCorrectedBreak).toBe('time_correction_multiple_intervals');
  });

  test('changes nothing of a closed month, and counts once the month is reopened and closed again', () => {
    expect(output.closedBefore).toEqual({
      closed: { before: 300, counted: 0 },
      reopened: { before: 0, counted: 360 },
      // Another correction of 30 minutes in the reopened month.
      answer: 'approved',
      corrected: { before: 0, counted: 390 },
      closedAgain: { before: 390, counted: 0 },
    });
  });

  const counts = (work: number, pause: number, ...blockedBy: string[]) => {
    const minutes = { work, break: pause };
    return { week: minutes, zeitkonto: minutes, blockedBy };
  };

  test('counts the same on a day from before live capture', () => {
    expect(output.olderDay).toEqual({ recorded: counts(300, 60), corrected: counts(360, 0) });
  });

  test('adds nothing to the job that the start of an older break names', () => {
    expect(output.olderBreakOnAJob).toEqual({
      recorded: counts(300, 60),
      corrected: counts(360, 0),
      job: { card: 0, billing: 0 },
    });
  });

  test('ends where an older clock-in goes on after it, less than a minute later', () => {
    // The clock-in follows by 0, 1, 59 999 and 60 000 milliseconds. From a minute on the break end lacks its end.
    const rounded = output.olderClockIns.map(({ recorded, corrected }) =>
      [recorded, corrected].map(({ week, zeitkonto, blockedBy }) => {
        expect(Math.round(week.work)).toBe(zeitkonto.work);
        return [zeitkonto.work, zeitkonto.break, ...blockedBy];
      }),
    );
    expect(rounded).toEqual([
      [
        [300, 60],
        [360, 0],
      ],
      [
        [300, 60],
        [360, 0],
      ],
      [
        [299, 60],
        [359, 0],
      ],
      [
        [299, 60, 'missing_clock'],
        [359, 0, 'missing_clock'],
      ],
    ]);
  });

  test('marks both rows of an older boundary that waits for a new time', () => {
    expect(output.pendingEndOfOlderBreak).toEqual(['13:00 clock_out', '13:00 clock_in']);
  });

  test('bills the finished work before it while it or the time after it runs, and the clock keeps its count', () => {
    // Four hours on the job until 12:00, read at 13:10; the clock-out at 14:00 changes neither count.
    const expected = { billing: 240, presence: 310, clockOut: [360, 360], billingAfter: 240 };
    expect(output.whileItRuns).toEqual({
      'the corrected break': expected,
      'work after it': expected,
      'a real break after it': expected,
    });
  });

  test('counts and shows as live time does beside an entry that waits for a decision or was refused', () => {
    expect(output.undecided).toEqual({ different: [], zeitkonto: ['{"work":360,"break":0}'] });
  });

  test('refuses a block moved onto it on the day after it began, and no hour is lost', () => {
    const counted = { week: { work: 630, break: 0 }, zeitkonto: { work: 630, break: 0 } };
    expect(output.blockMovedOntoIt).toMatchObject({
      answer: 'overlapping_time_block',
      before: counted,
      after: counted,
    });
  });

  test('takes no other break by the approval of one that waited', () => {
    expect(output.realBreakInside).toEqual({
      approved: 'correction_timeline_conflict',
      minutesStay: true,
    });
  });

  test('blocks no month and shows no piece of zero minutes where it follows another break at once', () => {
    expect(output.noWorkBetweenBreaks).toEqual({
      week: { work: 360, break: 60 },
      zeitkonto: { work: 360, break: 60 },
      blockedBy: [],
      calendar: ['08:00–13:00 work break', '13:00–14:00 work', '14:00–15:00 work'],
      entries: [
        '08:00 clock_in work',
        '12:00 break_start break',
        '13:00 break_end work',
        '13:00 clock_out work',
        '13:00 clock_in work',
        '14:00 clock_out work',
        '14:00 clock_in work',
        '15:00 clock_out work',
      ],
    });
  });
});
