import { afterEach, describe, expect, test } from 'bun:test';
import { buildTimeCorrectionProposedFacts } from '@/components/zeiterfassung/time-correction-dialog-facts';
import type { TimeCorrectionKind } from '@/lib/time-corrections/types';

// docs/features/time-tracking.md, "Corrections": an unchanged time keeps its recorded instant, and a
// changed one is Berlin time on every device, in the repeated autumn hour at the recorded UTC offset.

/** The instants a correction sends for the times its fields show. */
function timestampsOf(
  kind: TimeCorrectionKind,
  recordedAt: string,
  [startAt, splitAt = '', endAt = '']: [startAt: string, splitAt?: string, endAt?: string],
): string[] {
  return buildTimeCorrectionProposedFacts({
    kind,
    entry: {
      id: 'entry',
      organizationId: 'organization',
      userId: 'person',
      entryType: 'clock_in',
      timestamp: recordedAt,
      jobId: null,
      isManual: false,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: recordedAt,
      updatedAt: recordedAt,
    },
    baseEmployeeRecordId: 'record',
    activityKind: 'work',
    jobId: 'none',
    startAt,
    splitAt,
    endAt,
  }).map((fact) => fact.timestamp);
}

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  process.env.TZ = zoneBefore;
});

// 25 October 2026: 02:00 to 03:00 passes twice, first as summer time (UTC+2), then as winter time (UTC+1).
const repeatedHours = [
  { hour: 'first', recordedAt: '2026-10-25T00:20:33.123Z', at0230: '2026-10-25T00:30:00.000Z' },
  { hour: 'second', recordedAt: '2026-10-25T01:20:33.123Z', at0230: '2026-10-25T01:30:00.000Z' },
];

for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Kiritimati']) {
  describe(`a correction on a device in ${zone}`, () => {
    const inZone = (name: string, body: () => void) =>
      test(name, () => {
        process.env.TZ = zone;
        body();
      });

    for (const { hour, recordedAt, at0230 } of repeatedHours) {
      inZone(`an unchanged time in the ${hour} repeated hour keeps its recorded instant`, () => {
        for (const kind of ['edit', 'reclassify', 'reallocate', 'reassign'] as const) {
          expect(timestampsOf(kind, recordedAt, ['2026-10-25T02:20']), kind).toEqual([recordedAt]);
        }
      });

      inZone(`a time changed inside the ${hour} repeated hour stays in that hour`, () => {
        expect(timestampsOf('edit', recordedAt, ['2026-10-25T02:30'])).toEqual([at0230]);
      });

      inZone(`a split keeps an unchanged start in the ${hour} repeated hour and its end at 03:20`, () => {
        expect(
          timestampsOf('split', recordedAt, ['2026-10-25T02:20', '2026-10-25T02:30', '2026-10-25T03:20']),
        ).toEqual([recordedAt, at0230, at0230, '2026-10-25T02:20:00.000Z']);
      });
    }

    inZone('a split from before the clock change ends in the first repeated hour', () => {
      expect(
        timestampsOf('split', '2026-10-24T23:20:00.000Z', [
          '2026-10-25T01:20',
          '2026-10-25T01:50',
          '2026-10-25T02:20',
        ]),
      ).toEqual([
        '2026-10-24T23:20:00.000Z',
        '2026-10-24T23:50:00.000Z',
        '2026-10-24T23:50:00.000Z',
        '2026-10-25T00:20:00.000Z',
      ]);
    });

    inZone('a time on an ordinary day is Berlin time in summer and in winter', () => {
      expect(
        timestampsOf('split', '2026-10-14T08:00:00.000Z', [
          '2026-10-14T09:45',
          '2026-10-14T10:30',
          '2026-10-14T11:00',
        ]),
      ).toEqual([
        '2026-10-14T07:45:00.000Z',
        '2026-10-14T08:30:00.000Z',
        '2026-10-14T08:30:00.000Z',
        '2026-10-14T09:00:00.000Z',
      ]);
      expect(timestampsOf('edit', '2026-10-14T08:00:00.000Z', ['2026-01-14T10:00'])).toEqual([
        '2026-01-14T09:00:00.000Z',
      ]);
    });

    inZone('a time in the skipped spring hour moves forward by that hour', () => {
      expect(timestampsOf('edit', '2026-03-29T00:20:00.000Z', ['2026-03-29T02:30'])).toEqual([
        '2026-03-29T01:30:00.000Z',
      ]);
    });
  });
}
