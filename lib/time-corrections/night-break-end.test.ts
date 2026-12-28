import { describe, expect, mock, test } from 'bun:test';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';
import { clockMinutes } from '@/lib/testing/time-correction-arbitraries';
import { createActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import { createSegmentCorrectionSnapshot } from './segment-snapshot';
import {
  correctionTimelineWindow,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from './timeline-validation';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';

// docs/features/time-tracking.md, "Corrections": an edit of a break end changes that break end, and
// the end of the shift with it when the shift ended in that break. It never drops recorded time. A
// break over midnight starts on the day before, so its start at 00:00 does not move.

const ORGANIZATION = '8a000000-0000-4000-8000-000000000001';
const RECORD = '8a000000-0000-4000-8000-000000000002';
const USER = '8a000000-0000-4000-8000-000000000003';
const SOURCE = '8a000000-0000-4000-8000-000000000004';
const OPERATION = '8a000000-0000-4000-8000-000000000005';

const tables = {
  employee_records: [{ id: RECORD, organization_id: ORGANIZATION, user_id: USER }],
  organization_members: [{ organization_id: ORGANIZATION, user_id: USER, role: 'employee' }],
  jobs: [],
  time_entries: new Array<Record<string, string>>(),
};
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => createInMemoryAdmin(tables) }));
const { proposeSubmission } = await import('./submission');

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

/**
 * The submission of a new time for one entry, by default the break end `n2`, as the server takes it.
 * `originalTimestamp` names the opened entry of a live source.
 */
async function correct(
  snapshot: TimeCorrectionSnapshot,
  kind: 'correction_application' | 'canonical_segment',
  time: string,
  named: Pick<TimeCorrectionFact, 'factId' | 'entryType'> = { factId: 'n2', entryType: 'break_end' },
  originalTimestamp?: string,
) {
  const source = { kind, id: SOURCE };
  const result = await proposeSubmission({
    submission: {
      organizationId: ORGANIZATION,
      subjectEmployeeRecordId: RECORD,
      kind: 'edit',
      reason: 'Zeit falsch',
      source: { ...source, factId: named.factId, originalTimestamp },
      proposedFacts: [
        {
          factId: 'changed',
          employeeRecordId: RECORD,
          entryType: named.entryType,
          timestamp: at(time),
          jobId: null,
          activityKind: 'work',
        },
      ],
      operationId: OPERATION,
    },
    subject: { id: RECORD, userId: USER, role: 'employee' },
    sourceInputs: [source],
    contexts: [{ source: { ...source, version: 'fingerprint' }, snapshot }],
  });
  return result.success ? result : { error: result.error };
}

const liveSegment = (kind: 'work' | 'break', id: string, start: string, end: string): TimeSegmentFact => ({
  ...(kind === 'work' ? createActivitySelection('work') : createActivitySelection('break')),
  id,
  sessionId: 'session',
  organizationId: ORGANIZATION,
  employeeRecordId: RECORD,
  startedAt: at(start),
  endedAt: at(end),
});
/** Live-captured from 20:00 to 00:30, in a break from 23:30 (Berlin). */
const livePause = liveSegment('break', SOURCE, '21:30', '22:30');
const liveSession = [liveSegment('work', 'work', '18:00', '21:30'), livePause];
/** The break's facts as the server reads them: from 00:00 on it has a clock-in of its own. */
const livePauseFacts = createSegmentCorrectionSnapshot(livePause, liveSession, USER).facts;

const recorded = (facts: readonly TimeCorrectionFact[]) =>
  facts.map((item) => [item.entryType, item.timestamp]);

describe('A new break end on a night shift', () => {
  // Berlin is UTC+2 on this date, so midnight is 22:00 here. Without the opened entry's recorded time
  // a request for live time names only the type of the entry and its new time.
  const pause = (factId: string, entryType: 'break_start' | 'break_end', time: string) => ({
    ...fact(factId, entryType, time),
    activityKind: 'break' as const,
  });
  const night = (...facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({
    schemaVersion: 1,
    facts: splitCorrectionFactsAtMidnight(facts),
  });
  // 18:00 to 00:30, in a break from 23:00 (Berlin).
  const oneBreak = night(
    fact('n0', 'clock_in', '16:00'),
    pause('n1', 'break_start', '21:00'),
    pause('n2', 'break_end', '22:30'),
    { ...fact('n3', 'clock_out', '22:30'), activityKind: 'break' },
  );
  // 18:00 to 00:30, with a break from 19:00 to 19:30 and in another from 22:00 (Berlin).
  const twoBreaks = night(
    fact('n0', 'clock_in', '16:00'),
    pause('n1', 'break_start', '17:00'),
    fact('n2', 'break_end', '17:30'),
    pause('n3', 'break_start', '20:00'),
    pause('n4', 'break_end', '22:30'),
    { ...fact('n5', 'clock_out', '22:30'), activityKind: 'break' },
  );
  const newBreakEnd = (snapshot: TimeCorrectionSnapshot, time: string, opened?: string) =>
    correct(snapshot, 'canonical_segment', time, undefined, opened && at(opened));
  /** The day's sequence check, which every submission passes after its order check. */
  const timelineRefusal = (facts: TimeCorrectionFact[]) =>
    validateCorrectionTimeline({
      entries: [],
      applications: [],
      candidates: [
        {
          applicationId: SOURCE,
          requestId: OPERATION,
          appliedAt: at('23:00'),
          appliedBy: USER,
          sourceFingerprint: 'fingerprint',
          sources: [],
          snapshot: { schemaVersion: 1, facts },
        },
      ],
      organizationId: ORGANIZATION,
      affectedDays: correctionTimelineWindow(facts)?.affectedDays ?? new Set(),
    });

  test('before the start of its break is refused', async () => {
    expect(await newBreakEnd(oneBreak, '20:00')).toEqual({ error: 'invalid_time_order' });
  });

  test('at the start of its break is refused by the day’s sequence, and drops nothing', async () => {
    const result = await newBreakEnd(oneBreak, '21:00');
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(result.proposed.facts).toHaveLength(oneBreak.facts.length);
    expect(timelineRefusal(result.proposed.facts)).toBe('correction_timeline_conflict');
  });

  test('of the first of two breaks keeps the second break and the work between them', async () => {
    const result = await newBreakEnd(twoBreaks, '17:45');
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual(
      recorded(
        twoBreaks.facts.map((item) => (item.factId === 'n2' ? { ...item, timestamp: at('17:45') } : item)),
      ),
    );
    expect(timelineRefusal(result.proposed.facts)).toBeNull();
  });

  test('of the last of two breaks is refused when the request does not say which one it means', async () => {
    expect(await newBreakEnd(twoBreaks, '22:45')).toEqual({ error: 'invalid_time_order' });
  });

  test.each([
    ['later', '22:45', { work: 210, rest: 195 }],
    ['on the evening before', '21:30', { work: 210, rest: 120 }],
  ] as const)(
    'of the last of two breaks ends the shift there when the request names it (%s)',
    async (_, time, minutes) => {
      expect(clockMinutes(twoBreaks.facts)).toEqual({ work: 210, rest: 180 });
      const result = await newBreakEnd(twoBreaks, time, '22:30');
      if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
      expect(clockMinutes(result.proposed.facts)).toEqual(minutes);
      expect(timelineRefusal(result.proposed.facts)).toBeNull();
    },
  );

  test('at 00:00 ends the shift there when the shift ended in that break', async () => {
    expect(clockMinutes(oneBreak.facts)).toEqual({ work: 300, rest: 90 });
    const result = await newBreakEnd(oneBreak, '21:30', '22:00');
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(clockMinutes(result.proposed.facts)).toEqual({ work: 300, rest: 30 });
    expect(timelineRefusal(result.proposed.facts)).toBeNull();
  });

  test('of the last of two breaks is refused inside the work before it', async () => {
    expect(await newBreakEnd(twoBreaks, '19:00', '22:30')).toEqual({ error: 'invalid_time_order' });
  });

  test('before midnight keeps the work that starts at midnight right after the break', async () => {
    // 20:00 to 02:00, with a break from 23:30 to 00:00 (Berlin): the work after it starts at 00:00.
    const breakUpToMidnight = night(
      fact('n0', 'clock_in', '18:00'),
      pause('n1', 'break_start', '21:30'),
      fact('n2', 'break_end', '22:00'),
      fact('n3', 'clock_out', '23:59'),
    );
    const result = await correct(breakUpToMidnight, 'correction_application', '21:50');
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    // 10 minutes less break are 10 minutes more work.
    expect(clockMinutes(breakUpToMidnight.facts)).toEqual({ work: 329, rest: 30 });
    expect(clockMinutes(result.proposed.facts)).toEqual({ work: 339, rest: 20 });
  });
});

describe('A new start of a break', () => {
  // Berlin is UTC+2 on this date, so midnight is 22:00 here.
  const onBreak = (item: TimeCorrectionFact) => ({ ...item, activityKind: 'break' as const });
  const snapshot = (...facts: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({
    schemaVersion: 1,
    facts: splitCorrectionFactsAtMidnight(facts),
  });
  // 20:00 to 00:30, in a break from 23:30 (Berlin).
  const night = snapshot(
    fact('n0', 'clock_in', '18:00'),
    onBreak(fact('n1', 'break_start', '21:30')),
    onBreak(fact('n2', 'break_end', '22:30')),
    onBreak(fact('n3', 'clock_out', '22:30')),
  );
  const startOf = (source: TimeCorrectionSnapshot, time: string) => {
    const start = source.facts.find(
      (item) => item.entryType === 'break_start' && item.timestamp === at(time),
    );
    if (!start) throw new Error(`No break starts at ${time}.`);
    return start;
  };

  test('at midnight is refused, because the break started on the day before', async () => {
    const start = startOf(night, '22:00');
    expect(await correct(night, 'correction_application', '22:10', start)).toEqual({
      error: 'correction_crosses_midnight',
    });
  });

  test('at midnight is refused too for a live-captured break, whose edit names only the entry’s type', async () => {
    const start = { factId: 'unnamed', entryType: 'clock_in' as const };
    expect(
      await correct({ schemaVersion: 1, facts: livePauseFacts }, 'canonical_segment', '22:10', start),
    ).toEqual({
      error: 'correction_crosses_midnight',
    });
  });

  const startAtMidnight = (
    facts: readonly TimeCorrectionFact[],
    entryType: TimeCorrectionFact['entryType'],
  ) => facts.find((item) => item.entryType === entryType && item.timestamp === at('22:00'));

  test.each(['break_start', 'clock_in'] as const)(
    'at midnight is refused too when the stored facts name no activity (%s)',
    async (entryType) => {
      const facts = night.facts.map((item) => ({ ...item, activityKind: null }));
      const start = startAtMidnight(facts, entryType);
      expect(await correct({ ...night, facts }, 'correction_application', '22:10', start)).toEqual({
        error: 'correction_crosses_midnight',
      });
    },
  );

  test.each(['break', 'work'] as const)(
    'at midnight is refused too when only a clock-in goes on with the break, after a clock-out of %s',
    async (activityKind) => {
      // The break goes on after its break end, which carries it, so its second day has no break start.
      const goesOn = snapshot(
        fact('n0', 'clock_in', '18:00'),
        onBreak(fact('n1', 'break_start', '21:30')),
        onBreak(fact('n2', 'break_end', '21:50')),
        onBreak(fact('n3', 'clock_out', '22:30')),
      );
      const facts = goesOn.facts.map((item) =>
        item === startAtMidnight(goesOn.facts, 'clock_out') ? { ...item, activityKind } : item,
      );
      const start = startAtMidnight(facts, 'clock_in');
      expect(await correct({ ...goesOn, facts }, 'correction_application', '22:10', start)).toEqual({
        error: 'correction_crosses_midnight',
      });
    },
  );

  test('at midnight moves when the time before it was work', async () => {
    const pauseAfterWork = snapshot(
      fact('n0', 'clock_in', '18:00'),
      fact('n1', 'clock_out', '22:00'),
      onBreak(fact('n2', 'clock_in', '22:00')),
      onBreak(fact('n3', 'clock_out', '22:30')),
    );
    const start = { factId: 'n2', entryType: 'clock_in' as const };
    const result = await correct(pauseAfterWork, 'correction_application', '22:10', start);
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(recorded(result.proposed.facts)).toEqual([
      ['clock_in', at('18:00')],
      ['clock_out', at('22:00')],
      ['clock_in', at('22:10')],
      ['clock_out', at('22:30')],
    ]);
  });

  test.each(['correction_application', 'canonical_segment'] as const)(
    'by day moves the clock-in at its instant with it (%s)',
    async (kind) => {
      const day = snapshot(
        onBreak(fact('n0', 'clock_in', '08:00')),
        onBreak(fact('n1', 'break_start', '08:00')),
        onBreak(fact('n2', 'break_end', '08:30')),
        onBreak(fact('n3', 'clock_out', '08:30')),
      );
      const result = await correct(day, kind, '08:10', startOf(day, '08:00'));
      if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
      expect(recorded(result.proposed.facts)).toEqual([
        ['clock_in', at('08:10')],
        ['break_start', at('08:10')],
        ['break_end', at('08:30')],
        ['clock_out', at('08:30')],
      ]);
    },
  );

  describe('by day, right after other time', () => {
    const day = snapshot(
      fact('n0', 'clock_in', '08:00'),
      fact('n1', 'clock_out', '10:00'),
      onBreak(fact('n2', 'clock_in', '10:00')),
      onBreak(fact('n3', 'break_start', '10:00')),
      onBreak(fact('n4', 'break_end', '10:30')),
      onBreak(fact('n5', 'clock_out', '10:30')),
    );
    const newStart = (time: string) => correct(day, 'correction_application', time, startOf(day, '10:00'));

    test('moves later without dropping a fact or changing the time before it', async () => {
      const result = await newStart('10:10');
      if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
      expect(recorded(result.proposed.facts)).toEqual([
        ['clock_in', at('08:00')],
        ['clock_out', at('10:00')],
        ['clock_in', at('10:10')],
        ['break_start', at('10:10')],
        ['break_end', at('10:30')],
        ['clock_out', at('10:30')],
      ]);
    });

    test('is refused earlier, because it would overlap the time before it', async () => {
      expect(await newStart('09:50')).toEqual({ error: 'invalid_time_order' });
    });
  });

  test.each(['correction_application', 'canonical_segment'] as const)(
    'at midnight moves when the break really starts there (%s)',
    async (kind) => {
      const pause = [
        onBreak(fact('n2', 'clock_in', '22:00')),
        onBreak(fact('n3', 'break_start', '22:00')),
        onBreak(fact('n4', 'break_end', '22:30')),
        onBreak(fact('n5', 'clock_out', '22:30')),
      ];
      // A live-captured source holds the break alone, a correction the work before it too.
      const work = [fact('n0', 'clock_in', '18:00'), onBreak(fact('n1', 'clock_out', '22:00'))];
      const source = snapshot(...(kind === 'canonical_segment' ? [] : work), ...pause);
      const result = await correct(source, kind, '22:10', startOf(source, '22:00'));
      if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
      expect(recorded(result.proposed.facts).slice(-4)).toEqual([
        ['clock_in', at('22:10')],
        ['break_start', at('22:10')],
        ['break_end', at('22:30')],
        ['clock_out', at('22:30')],
      ]);
    },
  );

  test('on the day before moves, and the break still runs over midnight', async () => {
    const result = await correct(night, 'correction_application', '21:40', startOf(night, '21:30'));
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(clockMinutes(night.facts)).toEqual({ work: 210, rest: 60 });
    expect(clockMinutes(result.proposed.facts)).toEqual({ work: 220, rest: 50 });
  });

  test('at the start of the work it follows moves, which gives that work its time', async () => {
    const day = snapshot(
      fact('n0', 'clock_in', '08:00'),
      onBreak(fact('n1', 'break_start', '08:00')),
      fact('n2', 'break_end', '08:30'),
      fact('n3', 'clock_out', '10:00'),
    );
    const result = await correct(day, 'correction_application', '08:10', startOf(day, '08:00'));
    if (!('proposed' in result)) throw new Error(`refused: ${result.error}`);
    expect(clockMinutes(result.proposed.facts)).toEqual({ work: 100, rest: 20 });
  });
});

describe('A calendar drag of the day after a break over midnight', () => {
  // 20:00 to 00:30, in a break from 23:30 (Berlin). The calendar shows the time from 00:00 as a block
  // of its own; dragging it would move the start of a break that began on the day before.
  const onBreak = (item: TimeCorrectionFact) => ({ ...item, activityKind: 'break' as const });
  const evening = [
    fact('e0', 'clock_in', '18:00'),
    onBreak(fact('e1', 'break_start', '21:30')),
    onBreak(fact('e2', 'break_end', '22:00')),
    onBreak(fact('e3', 'clock_out', '22:00')),
  ];
  const morning = [
    onBreak(fact('m0', 'clock_in', '22:00')),
    onBreak(fact('m1', 'break_start', '22:00')),
    onBreak(fact('m2', 'break_end', '22:30')),
    onBreak(fact('m3', 'clock_out', '22:30')),
  ];
  type Source = { kind: 'legacy_entry' | 'correction_application' | 'canonical_segment'; id: string };
  type Context = Parameters<typeof proposeSubmission>[0]['contexts'][number];
  const wholeSource = (
    source: Source,
    facts: TimeCorrectionFact[],
    segment?: Context['segment'],
  ): Context => ({
    source: { ...source, version: 'v1' },
    snapshot: { schemaVersion: 1, facts },
    ...(segment ? { segment } : {}),
  });

  /** The morning's block, moved 10 minutes later whole, or at its start only. */
  const drag = async (
    contexts: Context[],
    sourceOf: (item: TimeCorrectionFact) => Source,
    edge: 'block' | 'start',
  ) => {
    const result = await proposeSubmission({
      submission: {
        organizationId: ORGANIZATION,
        subjectEmployeeRecordId: RECORD,
        kind: 'edit',
        reason: 'Zeit verschoben',
        source: null,
        proposedFacts: [],
        operationId: OPERATION,
        calendarAdjustment: morning.map((item) => ({
          source: { ...sourceOf(item), version: 'v1' },
          entryType: item.entryType,
          originalTimestamp: item.timestamp,
          timestamp:
            edge === 'block' || item.entryType === 'clock_in'
              ? new Date(Date.parse(item.timestamp) + 600_000).toISOString()
              : item.timestamp,
          employeeRecordId: RECORD,
        })),
      },
      subject: { id: RECORD, userId: USER, role: 'employee' },
      sourceInputs: contexts.flatMap(({ source }) => (source ? [{ kind: source.kind, id: source.id }] : [])),
      contexts,
    });
    return result.success ? recorded(result.proposed.facts) : { error: result.error };
  };
  const edges: Array<'block' | 'start'> = ['block', 'start'];
  const INCOMPLETE = { error: 'calendar_incomplete_source' };

  test.each(edges)(
    'is refused for an approved correction, which holds the evening too (%s)',
    async (edge) => {
      const source = { kind: 'correction_application' as const, id: SOURCE };
      expect(await drag([wholeSource(source, [...evening, ...morning])], () => source, edge)).toEqual(
        INCOMPLETE,
      );
    },
  );

  test.each(edges)(
    'is refused for live-captured time, whose break holds the evening too (%s)',
    async (edge) => {
      const source = { kind: 'canonical_segment' as const, id: SOURCE };
      expect(await drag([wholeSource(source, livePauseFacts, livePause)], () => source, edge)).toEqual(
        INCOMPLETE,
      );
    },
  );

  describe('of older entries, one source each', () => {
    const entrySource = (item: TimeCorrectionFact) => ({ kind: 'legacy_entry' as const, id: item.factId });
    const contexts = morning.map((item) => wholeSource(entrySource(item), [{ ...item, activityKind: null }]));
    const store = (facts: TimeCorrectionFact[]) => {
      tables.time_entries = facts.map((item) => ({
        id: item.factId,
        organization_id: ORGANIZATION,
        user_id: USER,
        entry_type: item.entryType,
        timestamp: item.timestamp,
        status: 'approved',
      }));
    };

    test.each(edges)(
      'is refused, because the evening’s clock-out at 00:00 is no part of it (%s)',
      async (edge) => {
        store([...evening, ...morning]);
        expect(await drag(contexts, entrySource, edge)).toEqual(INCOMPLETE);
      },
    );

    test('moves when nothing ran up to 00:00', async () => {
      store(morning);
      expect(await drag(contexts, entrySource, 'block')).toEqual([
        ['clock_in', at('22:10')],
        ['break_start', at('22:10')],
        ['break_end', at('22:40')],
        ['clock_out', at('22:40')],
      ]);
    });
  });
});
