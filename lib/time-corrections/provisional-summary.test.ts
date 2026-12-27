import { describe, expect, mock, test } from 'bun:test';
import * as berlin from '@werkflow/domain/berlin';
import type { TimeCorrectionFact, TimeCorrectionKind, TimeCorrectionSnapshot } from './types';

// Counts every step from one Berlin day to the next, so a test can bound the summary's work.
const realAddLocalDays = berlin.addLocalDays;
let dayStepCount = 0;
mock.module('@werkflow/domain/berlin', () => ({
  ...berlin,
  addLocalDays: (localDate: string, days: number) => {
    dayStepCount += 1;
    return realAddLocalDays(localDate, days);
  },
}));
const { summarizePendingCorrections } = await import('./provisional-summary');

function fact(
  entryType: TimeCorrectionFact['entryType'],
  timestamp: string,
  userId = 'user',
): TimeCorrectionFact {
  return {
    factId: `${entryType}-${timestamp}-${userId}`,
    employeeRecordId: 'employee',
    userId,
    entryType,
    timestamp,
    jobId: null,
    activityKind: 'work',
    isManual: true,
  };
}

const snapshot = (...facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({ schemaVersion: 1, facts });

function request(
  beforeSnapshot: TimeCorrectionSnapshot,
  proposedSnapshot: TimeCorrectionSnapshot,
  kind: TimeCorrectionKind = 'edit',
) {
  return {
    kind,
    revision: {
      revision: 1,
      reason: 'Vergessen',
      beforeSnapshot,
      proposedSnapshot,
      createdBy: 'user',
      createdAt: '2026-10-28T08:00:00.000Z',
    },
  };
}

describe('the pending corrections in sum', () => {
  test('name the Berlin days they change, once each and in order', () => {
    const summary = summarizePendingCorrections(
      [
        // 27.10. in Berlin: 06:00 to 14:30 local.
        request(
          snapshot(),
          snapshot(
            fact('clock_in', '2026-10-27T05:00:00.000Z'),
            fact('clock_out', '2026-10-27T13:30:00.000Z'),
          ),
        ),
        // 26.10. in Berlin, although 23:30 UTC of the 25th.
        request(
          snapshot(
            fact('clock_in', '2026-10-25T23:30:00.000Z'),
            fact('clock_out', '2026-10-26T07:00:00.000Z'),
          ),
          snapshot(
            fact('clock_in', '2026-10-25T23:30:00.000Z'),
            fact('clock_out', '2026-10-26T08:00:00.000Z'),
          ),
        ),
      ],
      'user',
    );
    expect(summary).toEqual({
      count: 2,
      submissionCount: 0,
      beforeMinutes: 450,
      proposedMinutes: 510 + 510,
      days: ['2026-10-26', '2026-10-27'],
    });
  });

  test('name the day a session ends at midnight as the day it was worked', () => {
    // 27.10. in Berlin: 18:00 to 00:00 local; the clock_out at midnight closes the 27th.
    const summary = summarizePendingCorrections(
      [
        request(
          snapshot(),
          snapshot(
            fact('clock_in', '2026-10-27T17:00:00.000Z'),
            fact('clock_out', '2026-10-27T23:00:00.000Z'),
          ),
        ),
      ],
      'user',
    );
    expect(summary.days).toEqual(['2026-10-27']);
  });

  test('name every day an unsplit interval spans, not only the days of its facts', () => {
    // A legacy approved interval from 26.10. 22:00 to 28.10. 02:00 local, shortened to end on the 26th.
    const summary = summarizePendingCorrections(
      [
        request(
          snapshot(
            fact('clock_in', '2026-10-26T21:00:00.000Z'),
            fact('clock_out', '2026-10-28T01:00:00.000Z'),
          ),
          snapshot(
            fact('clock_in', '2026-10-26T21:00:00.000Z'),
            fact('clock_out', '2026-10-26T22:30:00.000Z'),
          ),
        ),
      ],
      'user',
    );
    expect(summary.days).toEqual(['2026-10-26', '2026-10-27', '2026-10-28']);
  });

  test('count only the facts of the subject of a reassignment', () => {
    // A works 09:00 to 12:00 local on 26.10.; B's 10:00 to 11:00 sits inside it.
    const before = snapshot(
      fact('clock_in', '2026-10-26T08:00:00.000Z', 'a'),
      fact('clock_in', '2026-10-26T09:00:00.000Z', 'b'),
      fact('clock_out', '2026-10-26T10:00:00.000Z', 'b'),
      fact('clock_out', '2026-10-26T11:00:00.000Z', 'a'),
    );
    expect(summarizePendingCorrections([request(before, snapshot())], 'a').beforeMinutes).toBe(180);
    expect(summarizePendingCorrections([request(before, snapshot())], 'b').beforeMinutes).toBe(60);

    // A's interval from 26.10. to 30.10. spans B's interval on the 28th: A's days run through.
    const spanning = snapshot(
      fact('clock_in', '2026-10-26T08:00:00.000Z', 'a'),
      fact('clock_in', '2026-10-28T08:00:00.000Z', 'b'),
      fact('clock_out', '2026-10-28T09:00:00.000Z', 'b'),
      fact('clock_out', '2026-10-30T08:00:00.000Z', 'a'),
    );
    expect(summarizePendingCorrections([request(spanning, snapshot())], 'a').days).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
    ]);
    expect(summarizePendingCorrections([request(spanning, snapshot())], 'b').days).toEqual(['2026-10-28']);
  });

  test('name an interval of up to a week day by day, and a longer one by its first and last day', () => {
    // 01.10. 08:00 to 07.10. 16:00 local: seven days.
    const week = snapshot(
      fact('clock_in', '2026-10-01T06:00:00.000Z'),
      fact('clock_out', '2026-10-07T14:00:00.000Z'),
    );
    expect(summarizePendingCorrections([request(week, snapshot())], 'user').days).toEqual([
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
    ]);
    // 01.10. 08:00 to 08.10. 16:00 local: eight days; a proposal on the 5th lies inside them, the 9th after them.
    const longer = snapshot(
      fact('clock_in', '2026-10-01T06:00:00.000Z'),
      fact('clock_out', '2026-10-08T14:00:00.000Z'),
    );
    const proposed = snapshot(
      fact('clock_in', '2026-10-05T06:00:00.000Z'),
      fact('clock_out', '2026-10-05T14:00:00.000Z'),
      fact('clock_in', '2026-10-09T06:00:00.000Z'),
      fact('clock_out', '2026-10-09T14:00:00.000Z'),
    );
    expect(summarizePendingCorrections([request(longer, proposed)], 'user').days).toEqual([
      { first: '2026-10-01', last: '2026-10-08' },
      '2026-10-09',
    ]);
  });

  test('take steps bounded by the stored facts, not by the days between them', () => {
    // A legacy interval from 02.01.2023 to 27.10.2026, removed by the correction.
    const legacy = snapshot(
      fact('clock_in', '2023-01-02T07:00:00.000Z'),
      fact('clock_out', '2026-10-27T15:00:00.000Z'),
    );
    dayStepCount = 0;
    const summary = summarizePendingCorrections([request(legacy, snapshot())], 'user');
    // At most one week's listing per stored fact.
    expect(dayStepCount).toBeLessThanOrEqual(legacy.facts.length * 8);
    expect(summary.days).toEqual([{ first: '2023-01-02', last: '2026-10-27' }]);
  });
});

test('a break that a correction makes work, or work that it makes a break, changes the sum by its minutes', () => {
  const atEnd = (activityKind: 'work' | 'break') => {
    const activity =
      activityKind === 'break'
        ? ({ kind: 'break', allocationKind: 'none' } as const)
        : ({ kind: 'work', allocationKind: 'unallocated', jobId: null } as const);
    const recorded = (entryType: TimeCorrectionFact['entryType'], timestamp: string) => ({
      ...fact(entryType, timestamp),
      activityKind,
      activity,
    });
    return (start: 'break_start' | 'clock_in') =>
      snapshot(
        recorded(start, '2026-10-28T11:00:00.000Z'),
        ...(start === 'break_start' ? [recorded('break_end', '2026-10-28T12:00:00.000Z')] : []),
        recorded('clock_out', '2026-10-28T12:00:00.000Z'),
      );
  };
  const minutesOf = (start: 'break_start' | 'clock_in', from: 'work' | 'break', to: 'work' | 'break') => {
    const pending = [request(atEnd(from)(start), atEnd(to)(start))];
    const { beforeMinutes, proposedMinutes } = summarizePendingCorrections(pending, 'user');
    return { beforeMinutes, proposedMinutes };
  };
  expect(minutesOf('break_start', 'break', 'work')).toEqual({ beforeMinutes: 0, proposedMinutes: 60 });
  expect(minutesOf('clock_in', 'work', 'break')).toEqual({ beforeMinutes: 60, proposedMinutes: 0 });
});

test('a new end of a break that became work changes the sum by the minutes it moves', () => {
  const work = { kind: 'work', allocationKind: 'unallocated', jobId: null } as const;
  const recorded = (entryType: TimeCorrectionFact['entryType'], timestamp: string) => ({
    ...fact(entryType, timestamp),
    activity: work,
  });
  // The shift ended in the break from 12:00, which an approved correction made work.
  const until = (end: string) =>
    snapshot(
      recorded('break_start', '2026-10-28T11:00:00.000Z'),
      recorded('break_end', end),
      recorded('clock_out', end),
    );
  const pending = [request(until('2026-10-28T12:00:00.000Z'), until('2026-10-28T12:20:00.000Z'))];
  expect(summarizePendingCorrections(pending, 'user')).toMatchObject({
    beforeMinutes: 60,
    proposedMinutes: 80,
  });
});

test('a new start of a shift that runs since the day before counts up to midnight', () => {
  // Read at 01:00 in Berlin: midnight ends the first day's part, and the second one still runs.
  const since = (start: string) =>
    snapshot(
      fact('clock_in', start),
      fact('clock_out', '2026-10-27T23:00:00.000Z'),
      fact('clock_in', '2026-10-27T23:00:00.000Z'),
    );
  const pending = [request(since('2026-10-27T21:00:00.000Z'), since('2026-10-27T20:30:00.000Z'))];
  expect(summarizePendingCorrections(pending, 'user')).toMatchObject({
    beforeMinutes: 120,
    proposedMinutes: 150,
  });
});

describe('pending manual submissions in the sum', () => {
  test('count no time between two starts that both miss their end', () => {
    const startAt = (timestamp: string) => [
      { entryType: 'clock_in' as const, timestamp, activityKind: null },
    ];
    const summary = summarizePendingCorrections([], 'user', {
      pending: [startAt('2026-10-27T07:00:00.000Z'), startAt('2026-10-28T07:00:00.000Z')],
      acceptedOnTheirDays: [],
    });
    expect(summary).toMatchObject({ submissionCount: 2, beforeMinutes: 0, proposedMinutes: 0 });
  });

  test('count as time they would add, beside the corrections, on their own days', () => {
    // 27.10. in Berlin: a correction adds 06:00 to 08:00 local; a submission
    // of the 28th adds 09:00 to 17:00 local, an open clock-in of the 29th none.
    const summary = summarizePendingCorrections(
      [
        request(
          snapshot(),
          snapshot(
            fact('clock_in', '2026-10-27T05:00:00.000Z'),
            fact('clock_out', '2026-10-27T07:00:00.000Z'),
          ),
        ),
      ],
      'user',
      {
        pending: [
          [
            { entryType: 'clock_out', timestamp: '2026-10-28T16:00:00.000Z', activityKind: null },
            { entryType: 'clock_in', timestamp: '2026-10-28T08:00:00.000Z', activityKind: null },
          ],
          [{ entryType: 'clock_in', timestamp: '2026-10-29T06:00:00.000Z', activityKind: null }],
        ],
        acceptedOnTheirDays: [],
      },
    );
    expect(summary).toEqual({
      count: 1,
      submissionCount: 2,
      beforeMinutes: 0,
      proposedMinutes: 120 + 480,
      days: ['2026-10-27', '2026-10-28', '2026-10-29'],
    });
  });

  test('count a clock-in and the clock-out that closes it from separate submissions', () => {
    // 28.10. in Berlin: a forgotten start at 07:00 and a forgotten end at 15:00 local, submitted apart.
    const summary = summarizePendingCorrections([], 'user', {
      pending: [
        [{ entryType: 'clock_in', timestamp: '2026-10-28T06:00:00.000Z', activityKind: null }],
        [{ entryType: 'clock_out', timestamp: '2026-10-28T14:00:00.000Z', activityKind: null }],
      ],
      acceptedOnTheirDays: [],
    });
    expect(summary).toEqual({
      count: 0,
      submissionCount: 2,
      beforeMinutes: 0,
      proposedMinutes: 480,
      days: ['2026-10-28'],
    });
  });

  test('count a split as no change, also of work whose end only the break beside it holds', () => {
    const start = fact('clock_in', '2026-10-28T07:00:00.000Z');
    const pieces = [
      fact('clock_out', '2026-10-28T09:00:00.000Z'),
      fact('clock_in', '2026-10-28T09:00:00.000Z'),
    ];
    const end = fact('clock_out', '2026-10-28T11:00:00.000Z');
    for (const [closing, minutes] of [
      [[end], 240],
      [[], 0],
    ] as const) {
      const waiting = request(snapshot(start, ...closing), snapshot(start, ...pieces, ...closing), 'split');
      const { beforeMinutes, proposedMinutes, days } = summarizePendingCorrections([waiting], 'user');
      expect({ beforeMinutes, proposedMinutes, days }).toEqual({
        beforeMinutes: minutes,
        proposedMinutes: minutes,
        days: ['2026-10-28'],
      });
    }
  });

  test('count the time a submission closes or adds beside accepted time of its day', () => {
    // 28.10. in Berlin: an accepted clock-in at 09:00 and a forgotten clock-out at
    // 17:00 local; an accepted 06:00 to 07:00 stays as it was.
    const summary = summarizePendingCorrections([], 'user', {
      pending: [[{ entryType: 'clock_out', timestamp: '2026-10-28T16:00:00.000Z', activityKind: null }]],
      acceptedOnTheirDays: [
        { entryType: 'clock_in', timestamp: '2026-10-28T05:00:00.000Z', activityKind: null },
        { entryType: 'clock_out', timestamp: '2026-10-28T06:00:00.000Z', activityKind: null },
        { entryType: 'clock_in', timestamp: '2026-10-28T08:00:00.000Z', activityKind: null },
      ],
    });
    expect(summary).toEqual({
      count: 0,
      submissionCount: 1,
      beforeMinutes: 60,
      proposedMinutes: 60 + 480,
      days: ['2026-10-28'],
    });
  });

  test('count an accepted break of the day as no work, before and after', () => {
    // 28.10. in Berlin: accepted 08:00 to 10:00 changed to Pause, and a forgotten 10:00 to 12:00 local.
    const summary = summarizePendingCorrections([], 'user', {
      pending: [
        [
          { entryType: 'clock_in', timestamp: '2026-10-28T09:00:00.000Z', activityKind: null },
          { entryType: 'clock_out', timestamp: '2026-10-28T11:00:00.000Z', activityKind: null },
        ],
      ],
      acceptedOnTheirDays: [
        { entryType: 'clock_in', timestamp: '2026-10-28T07:00:00.000Z', activityKind: 'break' },
        { entryType: 'clock_out', timestamp: '2026-10-28T09:00:00.000Z', activityKind: null },
      ],
    });
    expect(summary).toMatchObject({ beforeMinutes: 0, proposedMinutes: 120 });
  });
});
