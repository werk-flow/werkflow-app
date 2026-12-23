import { afterEach, describe, expect, test } from 'bun:test';
import { planManualEntrySubmission } from '@/components/manual-entry-submission';

// docs/features/time-tracking.md, "Manual entries": a typed time is Berlin time on every device, and
// the day it is checked against is the whole Berlin day.

/** What „Speichern“ sends for this calendar day and these typed times. */
function planFor(
  [year, month, day]: readonly [year: number, month: number, day: number],
  clockInTime: string,
  clockOutTime: string,
) {
  return planManualEntrySubmission({
    isAdminOrManager: true,
    selectedUserId: 'employee',
    entryMode: 'both',
    // The date picker answers the picked day at the device's midnight.
    selectedDate: new Date(year, month - 1, day),
    clockInTime,
    clockOutTime,
    needsReason: false,
    reason: '',
    closedPeriods: [],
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
