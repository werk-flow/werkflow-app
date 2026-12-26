import { beforeAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  appliedFact,
  approved,
  boundary,
  candidateFor,
  liveShift,
  refusalOf,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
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
  movedBreak: z.record(
    z.string(),
    z.record(z.string(), z.object({ answer: z.string(), job: jobMinutes, otherJob: jobMinutes })),
  ),
  shortPieces: z.record(z.string(), z.unknown()),
  breakWithinAMinute: z.record(z.string(), z.array(z.string())),
  shortSplitOfAnOlderBuild: z.object({ answer: z.string(), later: z.array(z.string()) }),
  movedDayWithShortSwitch: z.array(z.string()),
  madeBreaks: z.record(z.string(), z.unknown()),
  splitOfCorrectedBreak: z.array(z.unknown()),
  twoCorrections: z.object({ split: secondCorrection, job: secondCorrection }),
  withoutBreak: z.record(z.string(), z.unknown()),
  newTimes: z.record(z.string(), z.unknown()),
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

  test('and a break that moves to the split time or before it exclude each other, so no job takes the other’s', () => {
    // The minutes of the split job and of the job after the break, which a refusal leaves as they were.
    const answers = Object.entries(output.movedBreak).flatMap(([moved, orders]) =>
      Object.entries(orders).map(([order, { answer, job, otherJob }]) => {
        expect([job, otherJob], `${moved}, ${order}`).toEqual([both(job.card), both(otherJob.card)]);
        return [`${moved}: ${order}`, answer, job.card, otherJob.card];
      }),
    );
    const conflict = 'correction_timeline_conflict';
    const refused = (moved: string, first: [number, number], now: number) => [
      [`${moved}: the split waits`, conflict, ...first],
      [`${moved}: the split waits with the break end`, conflict, first[0], now],
      [`${moved}: the split counts`, conflict, 240, now],
      [`${moved}: the split waits, one correction`, conflict, ...first],
      [`${moved}: the split waits with one correction`, conflict, 240, now],
      [`${moved}: the split counts, one correction`, 'calendar_incomplete_source', 240, now],
    ];
    expect(answers).toEqual([
      ...refused('before the split time', [60, 390], 210),
      ...refused('up to the split time', [60, 360], 210),
      ...refused('over the split time', [90, 330], 210),
      ...refused('from the split time', [120, 330], 210),
      ...refused('before the split time, with a second break', [60, 360], 180),
      ['after the split time: the split waits', 'approved', 150, 300],
      ['after the split time: the split waits with the break end', 'approved', 150, 300],
      ['after the split time: the split counts', 'approved', 150, 210],
      ...refused('after the split time', [150, 300], 210).slice(3),
    ]);
  });

  test('is refused where a piece is too short for its job to count it, and offered where one is not', () => {
    const refused = 'time_correction_split_keeps_session_bounds';
    expect(output.shortPieces).toEqual({
      '45 seconds on both sides': [false, refused],
      '45 seconds, then hours': [true, refused],
      'hours, then 45 seconds': [true, refused],
      'a minute and 45 seconds, then hours': [true, 'approved'],
    });
  });

  test('and a break that then starts within a minute of it exclude each other in every order', () => {
    const conflict = 'correction_timeline_conflict';
    expect(output.breakWithinAMinute).toEqual({
      '45 seconds after the split time': [conflict, conflict, conflict],
      '45 seconds after a split time from the phone': [conflict, conflict, conflict],
      'a minute after the split time': ['approved', 'approved', 'approved'],
    });
  });

  test('into a piece too short to count is refused at its approval too, and one approved before locks no day', () => {
    expect(output.shortSplitOfAnOlderBuild).toEqual({
      answer: 'correction_timeline_conflict',
      later: ['approved', 'approved'],
    });
  });

  test('is no switch of seconds that the clock recorded, so the calendar still moves that day', () => {
    expect(output.movedDayWithShortSwitch).toEqual(['approved', 'approved']);
  });

  test('leaves „Pause“ to the pieces that the server makes a break', () => {
    const refused = 'time_correction_multiple_intervals';
    expect(output.madeBreaks).toEqual({
      '08:00': [true, 'approved'],
      '10:00': [false, refused],
      '12:30': [false, refused],
      '13:00': [false, refused],
      '14:30': [true, 'approved'],
    });
  });

  test('is refused, and not offered, for work that a correction made a break', () => {
    expect(output.splitOfCorrectedBreak).toEqual([false, 'time_correction_multiple_intervals']);
  });

  test('and a new job for the same whole activity exclude each other: the first approval counts', () => {
    expect(output.twoCorrections).toEqual({
      split: {
        whileItWaits: 'time_correction_already_open',
        secondApproval: 'correction_timeline_conflict',
        afterTheApproval: 'time_correction_stale_source',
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

test('without a break an approved split or edit makes the original stale, but a fresh piece stays editable', () => {
  const stale = {
    web: 'time_correction_stale_source',
    phone: 'version_conflict',
    requests: 1,
    minutesStay: true,
  };
  expect(output.withoutBreak).toEqual({
    split: { ...stale, fresh: 'approved' },
    edit: stale,
    overlap: {
      web: 'correction_timeline_conflict',
      phone: 'version_conflict',
      requests: 0,
      minutesStay: true,
    },
  });
});

test('two new times of one request need two ids', () => {
  const distinct = { answer: 'accepted', requests: 1 };
  expect(output.newTimes).toEqual({
    web: { repeated: { answer: 'invalid_input', requests: 0 }, distinct },
    phone: { repeated: { answer: 'invalid', requests: 0 }, distinct },
  });
});

const berlin = (hours: number) => Date.parse('2026-07-14T22:00:00Z') + hours * 3_600_000;
const [SECOND, MINUTE] = [1 / 3600, 1 / 60];
const splitOf = (
  time: RecordedTime,
  source: string,
  [from, middle, until]: [number, number, number],
  activity: Parameters<typeof boundary>[2] = {},
) =>
  candidateFor(time, {
    kind: 'split',
    source,
    proposed: [
      boundary('clock_in', berlin(from), activity),
      boundary('clock_out', berlin(middle), activity),
      boundary('clock_in', berlin(middle), activity),
      boundary('clock_out', berlin(until), activity),
    ],
  });
/** What the timeline check answers for a correction that the submission builds. */
function answerTo(time: RecordedTime, correction: Parameters<typeof candidateFor>[1]) {
  const candidate = candidateFor(time, correction);
  if (!candidate) throw new Error('The submission refused it.');
  return refusalOf(time, candidate);
}

/** Work from 08:00 to 12:00, split at 10:00, a break until 12:30 and work until 16:00. */
function splitMorning() {
  const day = liveShift('day', berlin(8), [
    { kind: 'work', until: berlin(12) },
    { kind: 'break', until: berlin(12.5) },
    { kind: 'work', until: berlin(16) },
  ]);
  const split = splitOf(day, 'day-0', [8, 10, 12]);
  if (!split) throw new Error('The split was refused.');
  return { time: approved(day, split), split };
}

test('a refused entry between the work and its break does not hide where the work ends', () => {
  const day = liveShift('day', berlin(8), [
    { kind: 'work', until: berlin(12) },
    { kind: 'break', until: berlin(12.5) },
    { kind: 'work', until: berlin(16) },
  ]);
  const refused = recordedEntry('refused', 'clock_out', berlin(11), { status: 'rejected' });
  const time = { ...day, entries: [...day.entries, refused] };
  const split = splitOf(time, 'day-0', [8, 10, 12]);
  expect(split).not.toBeNull();
  if (split) expect(refusalOf(time, split)).toBeNull();
});

test('a split morning takes an added break that leaves both pieces their time, and none seconds beside the split', () => {
  const { time } = splitMorning();
  const added = (from: number, until: number) => {
    const proposed = [boundary('break_start', berlin(from)), boundary('break_end', berlin(until))];
    return answerTo(time, { kind: 'add', source: null, proposed });
  };
  const seconds = 45 * SECOND;
  expect([added(9, 9.5), added(9.5, 10), added(10, 10.5), added(10.5, 11)]).toEqual([null, null, null, null]);
  expect([added(9.5, 10 - seconds), added(10 + seconds, 10.5)]).toEqual([
    'correction_timeline_conflict',
    'correction_timeline_conflict',
  ]);
});

test('a half on another job still keeps the break after the split time, and its own start before it', () => {
  const { time, split } = splitMorning();
  const second = appliedFact(split.application.applicationId, 2);
  const proposed = [boundary('clock_in', berlin(10), { jobId: 'job', activityKind: 'work' })];
  const moved = candidateFor(time, { kind: 'reallocate', source: second, proposed });
  if (!moved) throw new Error('The new job was refused.');
  const onTwoJobs = approved(time, moved);
  const breakAt = (hours: number) =>
    answerTo(onTwoJobs, {
      kind: 'edit',
      source: 'day-1',
      proposed: [boundary('break_start', berlin(hours))],
    });
  const startAt = (hours: number) =>
    answerTo(onTwoJobs, {
      kind: 'edit',
      source: appliedFact(moved.application.applicationId, 0),
      proposed: [boundary('clock_in', berlin(hours))],
    });
  const conflict = 'correction_timeline_conflict';
  expect([breakAt(9.5), breakAt(10), breakAt(10.01), breakAt(10.5)]).toEqual([
    conflict,
    conflict,
    conflict,
    null,
  ]);
  expect([startAt(9.99), startAt(9.5)]).toEqual([conflict, null]);
});

/** The answers to a split and an added break in it, whichever comes first and in one batch. */
function withAddedBreak(
  time: RecordedTime,
  split: ReturnType<typeof splitOf>,
  [from, until]: [number, number],
  resumed: Parameters<typeof boundary>[2] = {},
) {
  const proposed = [boundary('break_start', berlin(from)), boundary('break_end', berlin(until), resumed)];
  const pause = candidateFor(time, { kind: 'add', source: null, proposed });
  if (!split || !pause) throw new Error('The submission refused it.');
  return [
    refusalOf(approved(time, split), pause),
    refusalOf(approved(time, pause), split),
    refusalOf(time, split, pause),
  ];
}

test('split work with an end of its own and an added break leave each other whole minutes, in every order', () => {
  const day = liveShift('day', berlin(12), [{ kind: 'work', until: berlin(16) }]);
  const split = splitOf(day, 'day-0', [12, 14, 16]);
  const conflict = 'correction_timeline_conflict';
  const breakFrom = (from: number) => withAddedBreak(day, split, [from, 14.5]);
  expect(breakFrom(14 + 45 * SECOND)).toEqual([conflict, conflict, conflict]);
  expect(breakFrom(14 + MINUTE)).toEqual([null, null, null]);
});

test('work on a job takes a split and an added break that resumes the job before the split time or at it', () => {
  const day = liveShift('day', berlin(8), [
    { kind: 'work', until: berlin(12), jobId: 'job' },
    { kind: 'break', until: berlin(12.5) },
    { kind: 'work', until: berlin(16), jobId: 'job' },
  ]);
  const onTheJob = { jobId: 'job', activityKind: 'work' } as const;
  const split = splitOf(day, 'day-0', [8, 10, 12], onTheJob);
  expect(withAddedBreak(day, split, [9, 9.5], onTheJob)).toEqual([null, null, null]);
  expect(withAddedBreak(day, split, [9.5, 10], onTheJob)).toEqual([null, null, null]);
});

test('a break moved before the split time is refused on one job too, or the second half would take the afternoon', () => {
  const day = liveShift('day', berlin(8), [
    { kind: 'work', until: berlin(12) },
    { kind: 'break', until: berlin(12.5) },
    { kind: 'work', until: berlin(16) },
  ]);
  const split = splitOf(day, 'day-0', [8, 10, 12]);
  const withBreakAt = (from: number, until: number) => {
    const edit = (source: string, fact: ReturnType<typeof boundary>) =>
      candidateFor(day, { kind: 'edit', source, proposed: [fact] });
    const start = edit('day-1', boundary('break_start', berlin(from)));
    const end = edit('day-2', boundary('break_end', berlin(until)));
    if (!split || !start || !end) throw new Error('The submission refused it.');
    expect(refusalOf(day, start, end)).toBeNull();
    return [
      refusalOf(approved(day, split), start, end),
      refusalOf(approved(day, start, end), split),
      refusalOf(day, split, start, end),
    ];
  };
  const conflict = 'correction_timeline_conflict';
  expect(withBreakAt(9, 9.5)).toEqual([conflict, conflict, conflict]);
  expect(withBreakAt(10.5, 11)).toEqual([null, null, null]);
});

test('a switch of seconds in a correction is no split, also when a split joins it or its day is edited', () => {
  const second = 9 + 30 * SECOND;
  const parts = [
    [8, 9, 'job'],
    [9, second, 'other'],
    [second, 11, 'job'],
    [11.5, 13, 'job'],
  ] as const;
  const proposed = parts.flatMap(([from, until, jobId]) => [
    boundary('clock_in', berlin(from), { jobId, activityKind: 'work' }),
    boundary('clock_out', berlin(until), { jobId, activityKind: 'work' }),
  ]);
  const none = liveShift('none', berlin(0), []);
  const added = candidateFor(none, { kind: 'add', source: null, proposed });
  if (!added) throw new Error('The added time was refused.');
  expect(refusalOf(none, added)).toBeNull();
  const day = approved(none, added);
  const factAt = (index: number) => appliedFact(added.application.applicationId, index);
  const split = splitOf(day, factAt(0), [8, 8.5, 9]);
  if (!split) throw new Error('The split was refused.');
  expect(refusalOf(day, split)).toBeNull();
  const end = [boundary('clock_out', berlin(11.5))];
  expect(answerTo(day, { kind: 'edit', source: factAt(5), proposed: end })).toBeNull();
});

test('a day that already holds a piece of seconds beside a split keeps its other corrections', () => {
  const { time } = splitMorning();
  const proposed = [boundary('break_start', berlin(10.01))];
  const pause = candidateFor(time, { kind: 'edit', source: 'day-1', proposed });
  if (!pause) throw new Error('The break was refused before the check.');
  expect(refusalOf(time, pause)).toBe('correction_timeline_conflict');
  const later = { kind: 'edit' as const, source: 'day-2', proposed: [boundary('clock_out', berlin(17))] };
  expect(answerTo(approved(time, pause), later)).toBeNull();
});

test('a break after corrected night work can still start at midnight, where that work is cut anyway', () => {
  const night = liveShift('night', berlin(20), [
    { kind: 'work', until: berlin(26) },
    { kind: 'break', until: berlin(27) },
    { kind: 'work', until: berlin(30) },
  ]);
  const job = [boundary('clock_in', berlin(20), { jobId: 'job', activityKind: 'work' })];
  const corrected = candidateFor(night, { kind: 'reallocate', source: 'night-0', proposed: job });
  if (!corrected) throw new Error('The new job was refused.');
  const proposed = [boundary('break_start', berlin(24))];
  expect(answerTo(approved(night, corrected), { kind: 'edit', source: 'night-1', proposed })).toBeNull();
});

test('a piece between the split time and midnight needs its minute too', () => {
  const night = liveShift('night', berlin(23), [{ kind: 'work', until: berlin(25) }]);
  const accepts = (middle: number) => splitOf(night, 'night-0', [23, middle, 25]) !== null;
  expect([24 - 30 * SECOND, 24 + 30 * SECOND].map(accepts)).toEqual([false, false]);
  expect([24 - MINUTE, 24, 24 + MINUTE].map(accepts)).toEqual([true, true, true]);
});

test('work that misses its end does not end at a break of the next day', () => {
  const start = { entryType: 'clock_in', timestamp: '2026-11-04T07:00:00.000Z' } as const;
  const breakOn = (day: string) => ({ entryType: 'break_start', timestamp: `${day}T11:00:00.000Z` }) as const;
  const [sameDay, nextDay] = [breakOn('2026-11-04'), breakOn('2026-11-05')];
  expect(breakThatEnds([start, sameDay], start)).toBe(sameDay);
  expect(breakThatEnds([start, nextDay], start)).toBeUndefined();
});
