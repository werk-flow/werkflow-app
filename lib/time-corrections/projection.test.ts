import { describe, expect, test } from 'bun:test';

import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

import { applyApprovedTimeCorrections, correctionsReadFrom, runningActivity } from './projection';
import type { TimeCorrectionApplicationProjection, TimeCorrectionFact } from './types';

const baseEntry: TimeEntry = {
  id: '10000000-0000-0000-0000-000000000001',
  userId: '10000000-0000-0000-0000-000000000002',
  organizationId: '10000000-0000-0000-0000-000000000003',
  entryType: 'clock_in',
  timestamp: '2026-09-01T06:00:00.000Z',
  isManual: true,
  jobId: null,
  status: 'approved',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: '2026-09-01T06:00:00.000Z',
  updatedAt: '2026-09-01T06:00:00.000Z',
  sourceKind: 'legacy_entry',
  sourceVersion: '2026-09-01 06:00:00+00',
};

function application(input: {
  id: string;
  sourceKind: TimeCorrectionApplicationProjection['sources'][number]['kind'];
  sourceId: string;
  timestamp: string;
}): TimeCorrectionApplicationProjection {
  return {
    applicationId: input.id,
    requestId: crypto.randomUUID(),
    appliedAt: '2026-09-01T08:00:00.000Z',
    appliedBy: '10000000-0000-0000-0000-000000000004',
    sourceFingerprint: 'a'.repeat(64),
    sources: [{ kind: input.sourceKind, id: input.sourceId, version: 'v1' }],
    snapshot: {
      schemaVersion: 1,
      facts: [
        {
          factId: 'start',
          employeeRecordId: '10000000-0000-0000-0000-000000000005',
          userId: baseEntry.userId,
          entryType: 'clock_in',
          timestamp: input.timestamp,
          jobId: null,
          activityKind: null,
          isManual: true,
        },
      ],
    },
  };
}

describe('applyApprovedTimeCorrections', () => {
  test('replaces a raw fact without mutating the source record', () => {
    const result = applyApprovedTimeCorrections(
      [baseEntry],
      [
        application({
          id: '20000000-0000-0000-0000-000000000001',
          sourceKind: 'legacy_entry',
          sourceId: baseEntry.id,
          timestamp: '2026-09-01T06:15:00.000Z',
        }),
      ],
      baseEntry.organizationId,
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.timestamp).toBe('2026-09-01T06:15:00.000Z');
    expect(result[0]?.correctionApplicationId).toBe('20000000-0000-0000-0000-000000000001');
    expect(baseEntry.timestamp).toBe('2026-09-01T06:00:00.000Z');
  });

  test('shows only the newest application in a sequential correction chain', () => {
    const first = application({
      id: '20000000-0000-0000-0000-000000000002',
      sourceKind: 'legacy_entry',
      sourceId: baseEntry.id,
      timestamp: '2026-09-01T06:15:00.000Z',
    });
    const second = application({
      id: '20000000-0000-0000-0000-000000000003',
      sourceKind: 'correction_application',
      sourceId: first.applicationId,
      timestamp: '2026-09-01T06:30:00.000Z',
    });
    const result = applyApprovedTimeCorrections([baseEntry], [first, second], baseEntry.organizationId);

    expect(result).toHaveLength(1);
    expect(result[0]?.timestamp).toBe('2026-09-01T06:30:00.000Z');
  });
});

test('a view reads the corrections from the start of the Berlin day before, also when that day has 25 or 23 hours', () => {
  for (const [viewStart, readFrom] of [
    ['2026-11-04T23:00:00.000Z', '2026-11-03T23:00:00.000Z'],
    ['2026-10-25T23:00:00.000Z', '2026-10-24T22:00:00.000Z'],
    ['2026-03-29T22:00:00.000Z', '2026-03-28T23:00:00.000Z'],
  ] as const)
    expect(correctionsReadFrom(viewStart), viewStart).toBe(readFrom);
});

describe('runningActivity', () => {
  const WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'unallocated', jobId: null };
  const PAUSE: TimeActivitySelection = { kind: 'break', allocationKind: 'none' };
  const drive = (travelRole: 'driver' | 'passenger'): TimeActivitySelection => ({
    kind: 'travel',
    allocationKind: 'unallocated',
    jobId: null,
    travelRoute: 'company_to_site',
    travelRole,
  });
  const live: TimeSegmentFact = {
    id: '10000000-0000-0000-0000-000000000006',
    sessionId: '10000000-0000-0000-0000-000000000007',
    organizationId: '10000000-0000-0000-0000-000000000003',
    employeeRecordId: '10000000-0000-0000-0000-000000000005',
    kind: 'break',
    allocationKind: 'none',
    jobId: null,
    internalType: null,
    travelRoute: null,
    travelRole: null,
    standbyContext: null,
    startedAt: '2026-09-01T20:00:00.000Z',
    endedAt: null,
  };
  /** The running segment, corrected into these facts of one evening and the night after it. */
  const corrected = (...facts: [TimeCorrectionFact['entryType'], string, TimeActivitySelection][]) => {
    const base = application({ id: 'a', sourceKind: 'canonical_segment', sourceId: live.id, timestamp: '' });
    return runningActivity(
      [live],
      [
        {
          ...base,
          snapshot: {
            schemaVersion: 1,
            facts: facts.map(([entryType, timestamp, activity], index) => ({
              factId: String(index),
              employeeRecordId: live.employeeRecordId,
              userId: baseEntry.userId,
              entryType,
              timestamp,
              jobId: null,
              activityKind: activity.kind,
              activity,
              isManual: true,
            })),
          },
        },
      ],
    );
  };

  test('goes on with the later of two drives that meet at midnight, not with what follows them', () => {
    expect(
      corrected(
        ['clock_in', '2026-09-01T20:00:00.000Z', drive('driver')],
        ['clock_out', '2026-09-01T22:00:00.000Z', drive('driver')],
        ['clock_in', '2026-09-01T22:00:00.000Z', drive('passenger')],
        ['break_start', '2026-09-01T22:50:00.000Z', PAUSE],
      ),
    ).toEqual({ startedAt: '2026-09-01T22:50:00.000Z', selection: PAUSE, before: drive('passenger') });
  });

  test('names no activity that the time does not count as', () => {
    expect(corrected(['break_start', '2026-09-01T20:00:00.000Z', WORK])?.selection).toBeNull();
  });
});
