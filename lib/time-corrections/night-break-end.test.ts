import { describe, expect, mock, test } from 'bun:test';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';
import { clockMinutes } from '@/lib/testing/time-correction-arbitraries';
import {
  correctionTimelineWindow,
  splitCorrectionFactsAtMidnight,
  validateCorrectionTimeline,
} from './timeline-validation';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';

// docs/features/time-tracking.md, "Corrections": an edit of a break end changes that break end, and
// the end of the shift with it when the shift ended in that break. It never drops recorded time.

const ORGANIZATION = '8a000000-0000-4000-8000-000000000001';
const RECORD = '8a000000-0000-4000-8000-000000000002';
const USER = '8a000000-0000-4000-8000-000000000003';
const SOURCE = '8a000000-0000-4000-8000-000000000004';
const OPERATION = '8a000000-0000-4000-8000-000000000005';

const tables = {
  employee_records: [{ id: RECORD, organization_id: ORGANIZATION, user_id: USER }],
  organization_members: [{ organization_id: ORGANIZATION, user_id: USER, role: 'employee' }],
  jobs: [],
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

/** The submission of a new time for the break end `n2`, as the server takes it. */
async function correct(
  snapshot: TimeCorrectionSnapshot,
  kind: 'correction_application' | 'canonical_segment',
  time: string,
) {
  const source = { kind, id: SOURCE };
  const result = await proposeSubmission({
    submission: {
      organizationId: ORGANIZATION,
      subjectEmployeeRecordId: RECORD,
      kind: 'edit',
      reason: 'Zeit falsch',
      source: { ...source, factId: 'n2' },
      proposedFacts: [
        {
          factId: 'changed',
          employeeRecordId: RECORD,
          entryType: 'break_end',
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

const recorded = (facts: readonly TimeCorrectionFact[]) =>
  facts.map((item) => [item.entryType, item.timestamp]);

describe('A new break end on a night shift', () => {
  // Berlin is UTC+2 on this date, so midnight is 22:00 here. A live-captured source names no opened
  // entry, only the type of the entry and its new time.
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
  const newBreakEnd = (snapshot: TimeCorrectionSnapshot, time: string) =>
    correct(snapshot, 'canonical_segment', time);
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

  test('of the last of two breaks is refused, because the request does not say which one it means', async () => {
    expect(await newBreakEnd(twoBreaks, '22:45')).toEqual({ error: 'invalid_time_order' });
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
