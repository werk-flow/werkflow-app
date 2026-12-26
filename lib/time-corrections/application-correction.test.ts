import { afterEach, describe, expect, mock, setSystemTime, test } from 'bun:test';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { clockMinutes } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';
import type { SubmitTimeCorrectionInput } from './validation';

// docs/features/time-tracking.md, "Corrections": a correction of time that
// came from an approved correction changes exactly the interval it names.
// Every sibling interval of that application stays as it was, or the server
// refuses the correction; it never changes or drops a sibling.

const ORGANIZATION = '89000000-0000-4000-8000-000000000001';
const RECORD = '89000000-0000-4000-8000-000000000002';
const USER = '89000000-0000-4000-8000-000000000003';
const OTHER_RECORD = '89000000-0000-4000-8000-000000000004';
const OTHER_USER = '89000000-0000-4000-8000-000000000005';
const JOB = '89000000-0000-4000-8000-000000000006';
const APPLICATION = '89000000-0000-4000-8000-000000000007';
const OPERATION = '89000000-0000-4000-8000-000000000008';

const tables = {
  employee_records: [
    { id: RECORD, organization_id: ORGANIZATION, user_id: USER },
    { id: OTHER_RECORD, organization_id: ORGANIZATION, user_id: OTHER_USER },
  ],
  organization_members: [
    { organization_id: ORGANIZATION, user_id: USER, role: 'employee' },
    { organization_id: ORGANIZATION, user_id: OTHER_USER, role: 'employee' },
  ],
  jobs: [{ id: JOB, organization_id: ORGANIZATION }],
};
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => createInMemoryAdmin(tables) }));
const { proposeSubmission } = await import('./submission');

type Kind = SubmitTimeCorrectionInput['kind'];
type ProposedFact = SubmitTimeCorrectionInput['proposedFacts'][number];

const at = (time: string) => `2026-10-14T${time}:00.000Z`;

const fact = (
  factId: string,
  entryType: TimeCorrectionFact['entryType'],
  time: string,
): TimeCorrectionFact => ({
  factId,
  employeeRecordId: RECORD,
  userId: USER,
  entryType,
  timestamp: at(time),
  jobId: null,
  activityKind: 'work',
  isManual: true,
});

/** Approved added time of two separate intervals: 08:00–10:00 and 13:00–15:00 (UTC). */
const twoIntervals: TimeCorrectionSnapshot = {
  schemaVersion: 1,
  facts: [
    fact('a0', 'clock_in', '08:00'),
    fact('a1', 'clock_out', '10:00'),
    fact('a2', 'clock_in', '13:00'),
    fact('a3', 'clock_out', '15:00'),
  ],
};

const proposed = (
  entryType: ProposedFact['entryType'],
  time: string,
  overrides: Partial<ProposedFact> = {},
) => ({
  factId: `changed-${entryType}-${time}`,
  employeeRecordId: RECORD,
  entryType,
  timestamp: at(time),
  jobId: null,
  activityKind: 'work' as const,
  ...overrides,
});

async function correct(input: {
  kind: Kind;
  factId: string;
  proposedFacts: ProposedFact[];
  snapshot?: TimeCorrectionSnapshot;
  sourceKind?: 'correction_application' | 'canonical_segment';
}) {
  const snapshot = input.snapshot ?? twoIntervals;
  const source = { kind: input.sourceKind ?? ('correction_application' as const), id: APPLICATION };
  const result = await proposeSubmission({
    submission: {
      organizationId: ORGANIZATION,
      subjectEmployeeRecordId: RECORD,
      kind: input.kind,
      reason: 'Zeit falsch',
      source: { ...source, factId: input.factId },
      proposedFacts: input.proposedFacts,
      operationId: OPERATION,
    },
    subject: { id: RECORD, userId: USER, role: 'employee' },
    sourceInputs: [source],
    contexts: [{ source: { ...source, version: 'fingerprint' }, snapshot }],
  });
  return result.success ? result : { error: result.error };
}

/** The facts as entry type, time and job, which is what recorded time counts. */
const recorded = (facts: readonly TimeCorrectionFact[]) =>
  facts.map((item) => [item.entryType, item.timestamp.slice(11, 16), item.jobId, item.employeeRecordId]);

const firstInterval = [
  ['clock_in', '08:00', null, RECORD],
  ['clock_out', '10:00', null, RECORD],
];

describe('A correction of one interval of an approved correction', () => {
  test('edits the start of that interval, not the first start of the application', async () => {
    const result = await correct({
      kind: 'edit',
      factId: 'a2',
      proposedFacts: [proposed('clock_in', '13:30')],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ...firstInterval,
      ['clock_in', '13:30', null, RECORD],
      ['clock_out', '15:00', null, RECORD],
    ]);
    expect(recorded(result.before.facts)).toEqual(recorded(twoIntervals.facts));
  });

  test('deletes that interval and keeps the other', async () => {
    const result = await correct({ kind: 'delete', factId: 'a2', proposedFacts: [] });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual(firstInterval);
  });

  test('splits that interval and keeps the other', async () => {
    const result = await correct({
      kind: 'split',
      factId: 'a2',
      proposedFacts: [
        proposed('clock_in', '13:00'),
        proposed('clock_out', '14:00'),
        proposed('clock_in', '14:00'),
        proposed('clock_out', '15:00'),
      ],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ...firstInterval,
      ['clock_in', '13:00', null, RECORD],
      ['clock_out', '14:00', null, RECORD],
      ['clock_in', '14:00', null, RECORD],
      ['clock_out', '15:00', null, RECORD],
    ]);
    expect(new Set(result.proposed.facts.map((item) => item.factId)).size).toBe(6);
  });

  test('reallocates that interval and keeps the other on its job', async () => {
    const result = await correct({
      kind: 'reallocate',
      factId: 'a3',
      proposedFacts: [proposed('clock_in', '13:00', { jobId: JOB })],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ...firstInterval,
      ['clock_in', '13:00', JOB, RECORD],
      ['clock_out', '15:00', JOB, RECORD],
    ]);
  });

  test('is refused as a reassignment, which would leave the application with facts of two people', async () => {
    const result = await correct({
      kind: 'reassign',
      factId: 'a2',
      proposedFacts: [proposed('clock_in', '13:00', { employeeRecordId: OTHER_RECORD })],
    });
    expect(result).toEqual({ error: 'time_correction_multiple_intervals' });
  });

  test('of the work after a break is refused for a deletion, which would leave the break open', async () => {
    const afterBreak: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [fact('f0', 'break_end', '10:30'), fact('f1', 'clock_out', '12:00')],
    };
    const result = await correct({ kind: 'delete', factId: 'f0', proposedFacts: [], snapshot: afterBreak });
    expect(result).toEqual({ error: 'time_correction_multiple_intervals' });
  });

  test('edits the second break of a session, not the first', async () => {
    const twoBreaks: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        fact('c0', 'clock_in', '07:00'),
        fact('c1', 'break_start', '09:00'),
        fact('c2', 'break_end', '09:15'),
        fact('c3', 'break_start', '12:00'),
        fact('c4', 'break_end', '12:30'),
        fact('c5', 'clock_out', '15:00'),
      ],
    };
    const result = await correct({
      kind: 'edit',
      factId: 'c3',
      proposedFacts: [proposed('break_start', '12:10')],
      snapshot: twoBreaks,
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(result.proposed.facts.map((item) => item.timestamp.slice(11, 16))).toEqual([
      '07:00',
      '09:00',
      '09:15',
      '12:10',
      '12:30',
      '15:00',
    ]);
  });

  test('edits with one proposed time only, so no other boundary moves', async () => {
    expect(
      await correct({
        kind: 'edit',
        factId: 'a2',
        proposedFacts: [proposed('clock_in', '13:30'), proposed('clock_out', '15:30')],
      }),
    ).toEqual({ error: 'invalid_shape' });
  });

  test('deletes the evening activity and keeps the one that starts at the next midnight', async () => {
    // 2026-10-14T22:00Z is midnight in Berlin: two activities of one context meet there.
    const meetAtMidnight: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        fact('e0', 'clock_in', '20:00'),
        fact('e1', 'clock_out', '22:00'),
        fact('e2', 'clock_in', '22:00'),
        fact('e3', 'clock_out', '23:00'),
      ],
    };
    const result = await correct({
      kind: 'delete',
      factId: 'e0',
      proposedFacts: [],
      snapshot: meetAtMidnight,
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '22:00', null, RECORD],
      ['clock_out', '23:00', null, RECORD],
    ]);
  });

  test('splits a drive and keeps it a drive with its route and role in both pieces', async () => {
    const drive: TimeActivitySelection = {
      kind: 'travel',
      allocationKind: 'unallocated',
      jobId: null,
      travelRoute: 'home_to_site',
      travelRole: 'driver',
    };
    const travel: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: twoIntervals.facts.map((item) => ({
        ...item,
        activityKind: 'travel',
        activity: drive,
      })),
    };
    // The dialog keeps a hidden earlier choice of work when the person switches to „Aufteilen“.
    const piece = (entryType: ProposedFact['entryType'], time: string) =>
      proposed(entryType, time, { activityKind: 'work' });
    const result = await correct({
      kind: 'split',
      factId: 'a0',
      snapshot: travel,
      proposedFacts: [
        piece('clock_in', '08:00'),
        piece('clock_out', '09:00'),
        piece('clock_in', '09:00'),
        piece('clock_out', '10:00'),
      ],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(result.proposed.facts.map((item) => item.activity)).toEqual(Array(6).fill(drive));
  });

  test('splits into two adjoining pairs only, so no other activity starts at a sibling', async () => {
    expect(
      await correct({
        kind: 'split',
        factId: 'a0',
        proposedFacts: [
          proposed('clock_in', '08:00'),
          proposed('clock_out', '09:00'),
          proposed('clock_in', '09:00'),
          proposed('clock_out', '10:00'),
          proposed('break_start', '13:00'),
        ],
      }),
    ).toEqual({ error: 'invalid_shape' });
  });

  test('refuses an edit that moves only the end past midnight', async () => {
    // 2026-10-14T22:00Z is midnight in Berlin.
    expect(
      await correct({ kind: 'edit', factId: 'a3', proposedFacts: [proposed('clock_out', '23:00')] }),
    ).toEqual({ error: 'correction_crosses_midnight' });
  });

  test('refuses an edit that moves a clock-out stored on its own to another day', async () => {
    const lonelyEnd: TimeCorrectionSnapshot = { schemaVersion: 1, facts: [fact('g0', 'clock_out', '15:00')] };
    expect(
      await correct({
        kind: 'edit',
        factId: 'g0',
        snapshot: lonelyEnd,
        proposedFacts: [proposed('clock_out', '23:00')],
      }),
    ).toEqual({ error: 'correction_crosses_midnight' });
  });

  test('without the fact it names is refused', async () => {
    expect(await correct({ kind: 'delete', factId: 'gone', proposedFacts: [] })).toEqual({
      error: 'source_not_found',
    });
  });
});

describe('A correction of an approved correction of one interval', () => {
  const oneInterval: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: [fact('d0', 'clock_in', '08:00'), fact('d1', 'clock_out', '10:00')],
  };

  test('deletes it whole', async () => {
    const result = await correct({ kind: 'delete', factId: 'd0', proposedFacts: [], snapshot: oneInterval });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(result.proposed.facts).toEqual([]);
  });

  test('reassigns it whole', async () => {
    const result = await correct({
      kind: 'reassign',
      factId: 'd0',
      proposedFacts: [proposed('clock_in', '08:00', { employeeRecordId: OTHER_RECORD })],
      snapshot: oneInterval,
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '08:00', null, OTHER_RECORD],
      ['clock_out', '10:00', null, OTHER_RECORD],
    ]);
  });
});

/** One session with a break, 08:00–10:00 work, 10:00–10:30 Pause, 10:30–12:00 work, and a sibling 13:00–15:00. */
const sessionWithBreak: TimeCorrectionSnapshot = {
  schemaVersion: 1,
  facts: [
    fact('b0', 'clock_in', '08:00'),
    fact('b1', 'break_start', '10:00'),
    fact('b2', 'break_end', '10:30'),
    fact('b3', 'clock_out', '12:00'),
    fact('s0', 'clock_in', '13:00'),
    fact('s1', 'clock_out', '15:00'),
  ],
};

const sibling = [
  ['clock_in', '13:00', null, RECORD],
  ['clock_out', '15:00', null, RECORD],
];

/** The facts with their activity, which a reclassification changes. */
const activities = (facts: readonly TimeCorrectionFact[]) =>
  facts.map((item) => [item.entryType, item.timestamp.slice(11, 16), item.activityKind, item.jobId]);

describe('A correction of one activity inside a session with a break', () => {
  afterEach(() => setSystemTime());
  const inSession = (input: Omit<Parameters<typeof correct>[0], 'snapshot'>) =>
    correct({ ...input, snapshot: sessionWithBreak });

  test('moves the job of the work after the break and keeps the break and the work before it', async () => {
    const result = await inSession({
      kind: 'reallocate',
      factId: 'b2',
      proposedFacts: [proposed('break_end', '10:30', { jobId: JOB })],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '08:00', null, RECORD],
      ['break_start', '10:00', null, RECORD],
      ['break_end', '10:30', JOB, RECORD],
      ['clock_out', '12:00', JOB, RECORD],
      ...sibling,
    ]);
  });

  test('makes the work before the break a call-out and keeps the work after it', async () => {
    const result = await inSession({
      kind: 'reclassify',
      factId: 'b0',
      proposedFacts: [proposed('clock_in', '08:00', { activityKind: 'callout' })],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(activities(result.proposed.facts).slice(0, 4)).toEqual([
      ['clock_in', '08:00', 'callout', null],
      ['break_start', '10:00', 'work', null],
      ['break_end', '10:30', 'work', null],
      ['clock_out', '12:00', 'work', null],
    ]);
  });

  test('is refused as a new activity of Pause, which would join it to the break', async () => {
    expect(
      await inSession({
        kind: 'reclassify',
        factId: 'b2',
        proposedFacts: [proposed('break_end', '10:30', { activityKind: 'break' })],
      }),
    ).toEqual({ error: 'time_correction_multiple_intervals' });
  });

  test('splits the work after the break and keeps the break', async () => {
    const result = await inSession({
      kind: 'split',
      factId: 'b2',
      proposedFacts: [
        proposed('clock_in', '10:30'),
        proposed('clock_out', '11:00'),
        proposed('clock_in', '11:00'),
        proposed('clock_out', '12:00'),
      ],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '08:00', null, RECORD],
      ['break_start', '10:00', null, RECORD],
      ['break_end', '10:30', null, RECORD],
      ['clock_out', '11:00', null, RECORD],
      ['clock_in', '11:00', null, RECORD],
      ['clock_out', '12:00', null, RECORD],
      ...sibling,
    ]);
    expect(new Set(result.proposed.facts.map((item) => item.factId)).size).toBe(8);
  });

  test('is refused as a split that moves the end of the work, which would move the break', async () => {
    expect(
      await inSession({
        kind: 'split',
        factId: 'b0',
        proposedFacts: [
          proposed('clock_in', '08:00'),
          proposed('clock_out', '09:00'),
          proposed('clock_in', '09:00'),
          proposed('clock_out', '10:15'),
        ],
      }),
    ).toEqual({ error: 'time_correction_split_keeps_session_bounds' });
  });

  test.each([2026, 2037])('deleting the last work in %i ends at the break', async (year) => {
    setSystemTime(new Date(Date.UTC(year, 10, 1)));
    const result = await inSession({ kind: 'delete', factId: 'b2', proposedFacts: [] });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '08:00', null, RECORD],
      ['clock_out', '10:00', null, RECORD],
      ...sibling,
    ]);
  });

  test.each([2026, 2037])('deleting the first work in %i starts at break end', async (year) => {
    setSystemTime(new Date(Date.UTC(year, 10, 1)));
    const result = await inSession({ kind: 'delete', factId: 'b0', proposedFacts: [] });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '10:30', null, RECORD],
      ['clock_out', '12:00', null, RECORD],
      ...sibling,
    ]);
  });

  test('is refused for the break itself', async () => {
    expect(await inSession({ kind: 'delete', factId: 'b1', proposedFacts: [] })).toEqual({
      error: 'time_correction_multiple_intervals',
    });
  });

  test('is refused as a deletion of work between two breaks, which could be one long break', async () => {
    const twoBreaks: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        fact('c0', 'clock_in', '07:00'),
        fact('c1', 'break_start', '09:00'),
        fact('c2', 'break_end', '09:15'),
        fact('c3', 'break_start', '12:00'),
        fact('c4', 'break_end', '12:30'),
        fact('c5', 'clock_out', '15:00'),
      ],
    };
    expect(await correct({ kind: 'delete', factId: 'c2', proposedFacts: [], snapshot: twoBreaks })).toEqual({
      error: 'time_correction_multiple_intervals',
    });
  });

  test('reassigns an application of that one session whole', async () => {
    const result = await correct({
      kind: 'reassign',
      factId: 'b2',
      snapshot: { schemaVersion: 1, facts: sessionWithBreak.facts.slice(0, 4) },
      proposedFacts: [proposed('break_end', '10:30', { employeeRecordId: OTHER_RECORD })],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', '08:00', null, OTHER_RECORD],
      ['break_start', '10:00', null, OTHER_RECORD],
      ['break_end', '10:30', null, OTHER_RECORD],
      ['clock_out', '12:00', null, OTHER_RECORD],
    ]);
  });

  test('is refused as a reassignment of a lone clock-out, which would leave its time open', async () => {
    expect(
      await correct({
        kind: 'reassign',
        factId: 'g0',
        snapshot: { schemaVersion: 1, facts: [fact('g0', 'clock_out', '15:00')] },
        proposedFacts: [proposed('clock_out', '15:00', { employeeRecordId: OTHER_RECORD })],
      }),
    ).toEqual({ error: 'time_correction_multiple_intervals' });
  });

  test('splits work whose stored bounds carry seconds, as the dialog names them to the minute', async () => {
    const withSeconds: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: sessionWithBreak.facts.map((item) =>
        item.factId === 'b2' ? { ...item, timestamp: '2026-10-14T10:30:17.000Z' } : item,
      ),
    };
    const result = await correct({
      kind: 'split',
      factId: 'b2',
      snapshot: withSeconds,
      proposedFacts: [
        proposed('clock_in', '10:30'),
        proposed('clock_out', '11:00'),
        proposed('clock_in', '11:00'),
        proposed('clock_out', '12:00'),
      ],
    });
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(result.proposed.facts.map((item) => item.timestamp.slice(11, 19))).toEqual([
      '08:00:00',
      '10:00:00',
      '10:30:17',
      '11:00:00',
      '11:00:00',
      '12:00:00',
      '13:00:00',
      '15:00:00',
    ]);
  });

  test('is refused as a deletion of the work on either side of a break over midnight', async () => {
    // 2026-10-14T22:00Z is midnight in Berlin. The break runs 23:50–00:10 and is stored split there.
    const breakOverMidnight: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        fact('m0', 'clock_in', '21:00'),
        fact('m1', 'break_start', '21:50'),
        fact('m2', 'break_end', '22:00'),
        fact('m3', 'clock_out', '22:00'),
        fact('m4', 'clock_in', '22:00'),
        fact('m5', 'break_start', '22:00'),
        fact('m6', 'break_end', '22:10'),
        fact('m7', 'clock_out', '23:00'),
      ],
    };
    for (const factId of ['m0', 'm6']) {
      expect(
        await correct({ kind: 'delete', factId, proposedFacts: [], snapshot: breakOverMidnight }),
      ).toEqual({
        error: 'time_correction_multiple_intervals',
      });
    }
  });

  test('is refused as a deletion of work that meets a break of the next or previous day at midnight', async () => {
    // 2026-10-14T22:00Z is midnight in Berlin. The session goes on over midnight with a break right there.
    const midnightBreak = (side: 'before' | 'after'): TimeCorrectionSnapshot => ({
      schemaVersion: 1,
      facts:
        side === 'after'
          ? [
              fact('n0', 'clock_in', '19:00'),
              fact('n1', 'break_start', '20:00'),
              fact('n2', 'break_end', '20:30'),
              fact('n3', 'clock_out', '22:00'),
              fact('n4', 'clock_in', '22:00'),
              fact('n5', 'break_start', '22:00'),
              fact('n6', 'break_end', '22:20'),
              fact('n7', 'clock_out', '23:00'),
            ]
          : [
              fact('p0', 'clock_in', '19:00'),
              fact('p1', 'break_start', '21:40'),
              fact('p2', 'break_end', '22:00'),
              fact('p3', 'clock_out', '22:00'),
              fact('p4', 'clock_in', '22:00'),
              fact('p5', 'break_start', '22:30'),
              fact('p6', 'break_end', '22:45'),
              fact('p7', 'clock_out', '23:00'),
            ],
    });
    // The work up to midnight, and the work from midnight.
    expect(
      await correct({ kind: 'delete', factId: 'n2', proposedFacts: [], snapshot: midnightBreak('after') }),
    ).toEqual({ error: 'time_correction_multiple_intervals' });
    expect(
      await correct({ kind: 'delete', factId: 'p4', proposedFacts: [], snapshot: midnightBreak('before') }),
    ).toEqual({ error: 'time_correction_multiple_intervals' });
  });

  test('is refused as a reassignment when the application holds another interval', async () => {
    expect(
      await inSession({
        kind: 'reassign',
        factId: 'b2',
        proposedFacts: [proposed('break_end', '10:30', { employeeRecordId: OTHER_RECORD })],
      }),
    ).toEqual({ error: 'time_correction_multiple_intervals' });
  });
});

describe('A new end of a night shift', () => {
  // Berlin is UTC+2 on this date, so 20:00–01:00 in Berlin is 18:00–23:00 here, and midnight is 22:00.
  const night = (...pause: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({
    schemaVersion: 1,
    facts: [
      fact('n0', 'clock_in', '18:00'),
      ...pause,
      fact('n3', 'clock_out', '22:00'),
      fact('n4', 'clock_in', '22:00'),
      fact('n5', 'clock_out', '23:00'),
    ],
  });
  const nights = {
    // 21:00–21:30 in Berlin.
    'a break': night(
      { ...fact('n1', 'break_start', '19:00'), activityKind: 'break' },
      fact('n2', 'break_end', '19:30'),
    ),
    'a gap': night(fact('n1', 'clock_out', '19:00'), fact('n2', 'clock_in', '19:30')),
    'no break': night(),
  };
  const newEnd = (
    pause: keyof typeof nights,
    time: string,
    sourceKind: 'correction_application' | 'canonical_segment',
  ) =>
    correct({
      kind: 'edit',
      factId: 'n5',
      proposedFacts: [proposed('clock_out', time)],
      snapshot: nights[pause],
      sourceKind,
    });

  test.each([
    ['a break', '21:00', { work: 150, rest: 30 }],
    ['a gap', '21:00', { work: 150, rest: 0 }],
    ['no break', '21:00', { work: 180, rest: 0 }],
    // 00:30 in Berlin.
    ['a break', '22:30', { work: 240, rest: 30 }],
    ['a gap', '22:30', { work: 240, rest: 0 }],
    ['no break', '22:30', { work: 270, rest: 0 }],
  ] as const)(
    'with %s ends the whole time at %s UTC and keeps nothing after it',
    async (pause, time, minutes) => {
      const result = await newEnd(pause, time, 'canonical_segment');
      if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
      expect(clockMinutes(result.proposed.facts)).toEqual(minutes);
      expect(result.proposed.facts.at(-1)?.timestamp).toBe(at(time));
      expect(recorded(result.before.facts)).toEqual(recorded(nights[pause].facts));
    },
  );

  // Each day's piece of an approved correction is its own interval, so its end stays on its day.
  test.each(['a break', 'a gap', 'no break'] as const)(
    'of an approved correction with %s moves on its own day and is refused on the day before',
    async (pause) => {
      const sameDay = await newEnd(pause, '22:30', 'correction_application');
      if (!('proposed' in sameDay)) throw new Error(`refused: ${sameDay.error}`);
      expect(recorded(sameDay.proposed.facts)).toEqual([
        ...recorded(nights[pause].facts.slice(0, -1)),
        ['clock_out', '22:30', null, RECORD],
      ]);
      expect(await newEnd(pause, '21:00', 'correction_application')).toEqual({
        error: 'correction_crosses_midnight',
      });
    },
  );
});

describe('A new end of a shift that ended in a break', () => {
  // 08:00–12:00 work and 12:00–12:30 break (UTC); the break end and the clock-out are one end.
  const shift: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: [
      fact('s0', 'clock_in', '08:00'),
      { ...fact('s1', 'break_start', '12:00'), activityKind: 'break' },
      { ...fact('s2', 'break_end', '12:30'), activityKind: 'break' },
      { ...fact('s3', 'clock_out', '12:30'), activityKind: 'break' },
    ],
  };
  const ends = [
    ['s2', 'break_end'],
    ['s3', 'clock_out'],
  ] as const;
  const newEnd = ([factId, entryType]: (typeof ends)[number], time: string) =>
    correct({ kind: 'edit', factId, proposedFacts: [proposed(entryType, time)], snapshot: shift });

  test('moves both facts of the end, whichever is corrected', async () => {
    for (const end of ends) {
      for (const time of ['12:15', '13:00']) {
        const result = await newEnd(end, time);
        if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
        expect(recorded(result.proposed.facts)).toEqual([
          ['clock_in', '08:00', null, RECORD],
          ['break_start', '12:00', null, RECORD],
          ['break_end', time, null, RECORD],
          ['clock_out', time, null, RECORD],
        ]);
      }
    }
  });

  test('before the break is refused', async () => {
    for (const end of ends) expect(await newEnd(end, '11:45')).toEqual({ error: 'invalid_time_order' });
  });
});

describe("The calendar's correction of an approved correction", () => {
  const source = { kind: 'correction_application' as const, id: APPLICATION, version: 'fingerprint' };
  const boundary = (entryType: TimeCorrectionFact['entryType'], time: string, newTime = time) => ({
    source,
    entryType,
    originalTimestamp: at(time),
    timestamp: at(newTime),
    employeeRecordId: RECORD,
  });
  /** A calendar submission: it names its sources in its boundaries and no applied fact. */
  const adjust = (calendarAdjustment: Array<ReturnType<typeof boundary>>) =>
    proposeSubmission({
      submission: {
        organizationId: ORGANIZATION,
        subjectEmployeeRecordId: RECORD,
        kind: 'edit',
        reason: 'Zeit verschoben',
        source: null,
        proposedFacts: [],
        operationId: OPERATION,
        calendarAdjustment,
      },
      subject: { id: RECORD, userId: USER, role: 'employee' },
      sourceInputs: [source],
      contexts: [{ source, snapshot: twoIntervals }],
    });

  test('of one interval of several is refused, never a partial replacement', async () => {
    expect(await adjust([boundary('clock_in', '13:00', '13:30'), boundary('clock_out', '15:00')])).toEqual({
      success: false,
      error: 'calendar_incomplete_source',
    });
  });

  test('moves each boundary by its own original time, not the first of its type', async () => {
    const result = await adjust([
      boundary('clock_in', '08:00'),
      boundary('clock_out', '10:00'),
      boundary('clock_in', '13:00', '13:30'),
      boundary('clock_out', '15:00'),
    ]);
    if (!result.success) throw new Error(result.error);
    expect(recorded(result.proposed.facts)).toEqual([
      ...firstInterval,
      ['clock_in', '13:30', null, RECORD],
      ['clock_out', '15:00', null, RECORD],
    ]);
  });
});
