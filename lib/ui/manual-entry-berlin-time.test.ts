import { afterEach, describe, expect, test } from 'bun:test';
import { planManualEntrySubmission } from '@/components/manual-entry-submission';
import type { KeptClockEvent } from '@/lib/time-corrections/timeline';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

// docs/features/time-tracking.md, "Manual entries": a typed time is Berlin time on every device, and
// the day it is checked against is the whole Berlin day.

/** What „Speichern“ sends for this calendar day and these typed times. */
function planFor(
  [year, month, day]: readonly [year: number, month: number, day: number],
  clockInTime: string,
  clockOutTime: string,
  keptEvents?: readonly KeptClockEvent[],
  selectedUserId = 'manager',
) {
  return planManualEntrySubmission({
    isAdminOrManager: true,
    selectedUserId,
    currentUserId: 'manager',
    entryMode: 'both',
    // The date picker answers the picked day at the device's midnight.
    selectedDate: new Date(year, month - 1, day),
    clockInTime,
    clockOutTime,
    needsReason: false,
    reason: '',
    closedPeriods: [],
    keptEvents,
  });
}

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  process.env.TZ = zoneBefore;
});

const days = [
  {
    name: 'a summer day',
    date: [2026, 7, 15],
    times: ['07:30', '16:00'],
    entries: ['2026-07-15T05:30:00.000Z', '2026-07-15T14:00:00.000Z'],
    dayRange: { from: '2026-07-14T22:00:00.000Z', to: '2026-07-15T21:59:59.999Z' },
  },
  {
    name: 'a winter day',
    date: [2026, 1, 14],
    times: ['07:30', '16:00'],
    entries: ['2026-01-14T06:30:00.000Z', '2026-01-14T15:00:00.000Z'],
    dayRange: { from: '2026-01-13T23:00:00.000Z', to: '2026-01-14T22:59:59.999Z' },
  },
  {
    name: 'the 23-hour day, with a start in the skipped hour moved forward by it',
    date: [2026, 3, 29],
    times: ['02:30', '05:00'],
    entries: ['2026-03-29T01:30:00.000Z', '2026-03-29T03:00:00.000Z'],
    dayRange: { from: '2026-03-28T23:00:00.000Z', to: '2026-03-29T21:59:59.999Z' },
  },
  {
    name: 'the 25-hour day, with a start in the first of the two repeated hours',
    date: [2026, 10, 25],
    times: ['02:20', '05:00'],
    entries: ['2026-10-25T00:20:00.000Z', '2026-10-25T04:00:00.000Z'],
    dayRange: { from: '2026-10-24T22:00:00.000Z', to: '2026-10-25T22:59:59.999Z' },
  },
] as const;

for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Kiritimati']) {
  describe(`„Zeit nachtragen“ on a device in ${zone}`, () => {
    for (const { name, date, times, entries, dayRange } of days) {
      test(`sends Berlin times for ${name}`, () => {
        process.env.TZ = zone;
        expect(planFor(date, times[0], times[1])).toMatchObject({
          entries: [
            { entryType: 'clock_in', timestamp: entries[0] },
            { entryType: 'clock_out', timestamp: entries[1] },
          ],
        });
      });

      test(`is checked against the whole Berlin day for ${name}`, () => {
        process.env.TZ = zone;
        expect(planFor(date, times[0], times[1])).toMatchObject({ dayRange });
      });
    }
  });
}

const WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'unallocated', jobId: null };
/** A session the phone kept: its start and its end as captured. */
const keptSession = (start: string, end: string): KeptClockEvent[] => [
  { operationId: 'start', action: 'start', capturedAt: start, selection: WORK },
  { operationId: 'end', action: 'end', capturedAt: end, selection: null },
];

describe('a session the phone kept in the repeated autumn hour', () => {
  const autumn = [2026, 10, 25] as const;
  const sent = (start: string, end: string) => ({
    entries: [
      { entryType: 'clock_in', timestamp: start },
      { entryType: 'clock_out', timestamp: end },
    ],
  });

  test('is filed at the hour it was captured in, the second as well as the first', () => {
    const second = keptSession('2026-10-25T01:20:00.000Z', '2026-10-25T04:00:00.000Z');
    expect(planFor(autumn, '02:20', '05:00', second)).toMatchObject(
      sent('2026-10-25T01:20:00.000Z', '2026-10-25T04:00:00.000Z'),
    );
    const first = keptSession('2026-10-25T00:20:00.000Z', '2026-10-25T04:00:00.000Z');
    expect(planFor(autumn, '02:20', '05:00', first)).toMatchObject(
      sent('2026-10-25T00:20:00.000Z', '2026-10-25T04:00:00.000Z'),
    );
  });

  test('keeps its hour when the person corrects the minutes', () => {
    const kept = keptSession('2026-10-25T01:20:00.000Z', '2026-10-25T04:00:00.000Z');
    expect(planFor(autumn, '02:30', '05:00', kept)).toMatchObject(
      sent('2026-10-25T01:30:00.000Z', '2026-10-25T04:00:00.000Z'),
    );
  });

  test('takes an end the phone did not capture on the side of its start', () => {
    const [start] = keptSession('2026-10-25T01:20:00.000Z', '2026-10-25T04:00:00.000Z');
    expect(planFor(autumn, '02:20', '02:50', start && [start])).toMatchObject(
      sent('2026-10-25T01:20:00.000Z', '2026-10-25T01:50:00.000Z'),
    );
  });

  test('gives its hour to nobody else and to no other autumn', () => {
    const kept = keptSession('2026-10-25T01:20:00.000Z', '2026-10-25T01:50:00.000Z');
    expect(planFor(autumn, '02:20', '02:50', kept, 'employee')).toMatchObject(
      sent('2026-10-25T00:20:00.000Z', '2026-10-25T00:50:00.000Z'),
    );
    expect(planFor([2025, 10, 26], '02:20', '02:50', kept)).toMatchObject(
      sent('2025-10-26T00:20:00.000Z', '2025-10-26T00:50:00.000Z'),
    );
  });

  test('may end at an earlier clock time than it started, and not before it started', () => {
    const across = keptSession('2026-10-25T00:50:00.000Z', '2026-10-25T01:10:00.000Z');
    expect(planFor(autumn, '02:50', '02:10', across)).toMatchObject(
      sent('2026-10-25T00:50:00.000Z', '2026-10-25T01:10:00.000Z'),
    );
    const within = keptSession('2026-10-25T01:10:00.000Z', '2026-10-25T01:50:00.000Z');
    expect(planFor(autumn, '02:50', '02:10', within)).toMatchObject({
      kind: 'invalid',
      fieldErrors: { clockOut: 'Die Einstempelzeit muss vor der Ausstempelzeit liegen.' },
    });
  });
});
