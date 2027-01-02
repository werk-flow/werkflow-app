import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { planManualEntrySubmission } from '@/components/manual-entry-submission';

// docs/features/time-tracking.md, "Manual entries": in the repeated autumn hour a time the phone
// captured keeps its side. 02:mm happens twice on 2026-10-25, at 00:mm and at 01:mm UTC.

const minute = fc.integer({ min: 0, max: 59 });
const side = fc.constantFrom('00', '01');
const padded = (value: number) => String(value).padStart(2, '0');
const instant = (utcHour: string, minutes: number) => `2026-10-25T${utcHour}:${padded(minutes)}:00.000Z`;

/** What „Speichern“ sends for the person's own session, captured at these instants, with these times in the form. */
function planForCaptured(
  captured: { start: string; end: string },
  clockInTime: string,
  clockOutTime: string,
) {
  return planManualEntrySubmission({
    isAdminOrManager: false,
    selectedUserId: 'employee',
    currentUserId: 'employee',
    entryMode: 'both',
    selectedDate: new Date(2026, 9, 25),
    clockInTime,
    clockOutTime,
    needsReason: false,
    reason: '',
    closedPeriods: [],
    keptEvents: [
      {
        operationId: 'start',
        action: 'start',
        capturedAt: captured.start,
        selection: { kind: 'work', allocationKind: 'unallocated', jobId: null },
      },
      { operationId: 'end', action: 'end', capturedAt: captured.end, selection: null },
    ],
  });
}

test('a corrected end is filed at the typed minutes, on the side the phone captured it', () => {
  fc.assert(
    fc.property(side, minute, minute, (utcHour, capturedMinute, typedMinute) => {
      const captured = { start: '2026-10-24T23:30:00.000Z', end: instant(utcHour, capturedMinute) };
      expect(planForCaptured(captured, '01:30', `02:${padded(typedMinute)}`)).toMatchObject({
        entries: [
          { entryType: 'clock_in', timestamp: captured.start },
          { entryType: 'clock_out', timestamp: instant(utcHour, typedMinute) },
        ],
      });
    }),
  );
});

test('a corrected start is filed at the typed minutes, on the side the phone captured it', () => {
  fc.assert(
    fc.property(side, minute, minute, (utcHour, capturedMinute, typedMinute) => {
      const captured = { start: instant(utcHour, capturedMinute), end: '2026-10-25T04:00:00.000Z' };
      expect(planForCaptured(captured, `02:${padded(typedMinute)}`, '05:00')).toMatchObject({
        entries: [
          { entryType: 'clock_in', timestamp: instant(utcHour, typedMinute) },
          { entryType: 'clock_out', timestamp: captured.end },
        ],
      });
    }),
  );
});
