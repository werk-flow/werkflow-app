import { afterEach, describe, expect, test } from 'bun:test';
import {
  applyDatePart,
  buildDraftEntry,
  validateEntryDetailsTimeline,
} from '@/components/kalender/entry-details-timeline';
import { historyRange } from '@/components/zeiterfassung/entry-history-range';

// docs/features/time-tracking.md, "Calendar edits": the calendar's entry details show and set recorded
// time in Berlin time on every device, and a block moved to another day keeps its Berlin times.

/** The date picker answers the picked day at the device's midnight. */
function picked(year: number, month: number, day: number): Date {
  const date = new Date(2000, month - 1, day);
  date.setFullYear(year);
  return date;
}

/** The recorded instant after the block's date changed to this day. */
function moved(recordedAt: string, ...day: Parameters<typeof picked>): string {
  return applyDatePart(new Date(recordedAt), picked(...day)).toISOString();
}

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  process.env.TZ = zoneBefore;
});

describe('a break up to the clock-out', () => {
  const at = (time: string) => new Date(`2026-07-15T${time}:00.000Z`);
  /** Work from 07:00 to 16:00 in Berlin, with these breaks. */
  const messageFor = (
    breaks: ReadonlyArray<readonly [start: string, end: string | null]>,
    clockOut: Date | null = at('14:00'),
    isClockedOut = clockOut !== null,
  ) =>
    validateEntryDetailsTimeline({
      editedClockIn: at('05:00'),
      editedClockOut: clockOut,
      displayedBreaks: breaks.map(([start, end]) => ({
        key: start,
        breakStartEntry: null,
        breakEndEntry: null,
        breakStart: at(start),
        breakEnd: end === null ? null : at(end),
      })),
      clockInDate: at('05:00'),
      clockOutDate: clockOut,
      isClockedOut,
    });
  const overlap = 'Pausen dürfen sich nicht überschneiden (Pause 2).';

  test('ends with the work at the latest', () => {
    expect(messageFor([['13:00', '14:00']])).toBeNull();
    expect(messageFor([['13:00', '14:01']])).toBe('Die Pause darf nicht nach dem Arbeitsende enden.');
  });

  test('without an end of its own ends at the clock-out as edited, and keeps every other rule', () => {
    expect(messageFor([['13:00', null]])).toBeNull();
    for (const start of ['14:00', '14:30'])
      expect(messageFor([[start, null]])).toBe('Der Pausenbeginn muss vor dem Arbeitsende liegen.');
    expect(messageFor([['05:00', null]])).toBe('Der Pausenbeginn muss nach dem Arbeitsbeginn liegen.');
    expect(
      messageFor([
        ['10:00', null],
        ['11:00', '11:30'],
      ]),
    ).toBe(overlap);
    expect(
      messageFor([
        ['10:00', '11:30'],
        ['11:00', null],
      ]),
    ).toBe(overlap);
  });

  test('may last until midnight, which closes its day', () => {
    const midnight = at('22:00');
    expect(messageFor([['20:00', null]], midnight)).toBeNull();
    expect(messageFor([['20:00', '22:00']], midnight)).toBeNull();
  });

  test('proposals neither occupy a minute nor change whose clock-out ends the break, but pending entries count', () => {
    const start = buildDraftEntry('start', 'clock_in', at('06:00'));
    const breakStartEntry = buildDraftEntry('pause', 'break_start', at('07:00'));
    const breakEndEntry = buildDraftEntry('end', 'break_end', at('07:30'));
    const out = buildDraftEntry('out', 'clock_out', at('08:00'));
    const message = (from: string, to: string, isProvisionalCorrection: boolean, end: string) => {
      const pending = [
        buildDraftEntry('other-start', 'clock_in', at(from)),
        buildDraftEntry('other-out', 'clock_out', at(to)),
      ].map((entry) => ({ ...entry, status: 'pending' as const, isProvisionalCorrection }));
      return validateEntryDetailsTimeline({
        editedClockIn: at('06:00'),
        editedClockOut: at('11:00'),
        displayedBreaks: [
          { key: 'pause', breakStartEntry, breakEndEntry, breakStart: at('07:00'), breakEnd: at(end) },
        ],
        clockInDate: at('06:00'),
        clockOutDate: at('08:00'),
        isClockedOut: true,
        clockOutId: out.id,
        dayEntries: [start, breakStartEntry, breakEndEntry, out, ...pending],
      });
    };
    expect(message('09:00', '10:00', true, '10:00')).toBeNull();
    expect(message('07:40', '07:50', true, '11:00')).toBeNull();
    expect(message('09:00', '10:00', false, '10:00')).toContain('12:00');
  });

  test('asks for its end while nobody clocked out, also where the calendar closed the day itself', () => {
    const missingEnd = 'Bitte gib für die Pause auch ein Pausenende an.';
    expect(messageFor([['13:00', null]], null)).toBe(missingEnd);
    expect(messageFor([['13:00', null]], new Date('2026-07-15T21:59:59.999Z'), false)).toBe(missingEnd);
  });
});

for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Kiritimati']) {
  describe(`the calendar's entry details on a device in ${zone}`, () => {
    const inZone = (name: string, body: () => void) =>
      test(name, () => {
        process.env.TZ = zone;
        body();
      });

    // Each time is 00:45 or 15:10 in Berlin: on another day in New York and in Kiritimati.
    inZone('a time moved to another day keeps its Berlin time and its seconds', () => {
      expect(moved('2026-07-14T22:45:33.123Z', 2026, 7, 16)).toBe('2026-07-15T22:45:33.123Z');
      expect(moved('2026-07-15T13:10:33.123Z', 2026, 7, 16)).toBe('2026-07-16T13:10:33.123Z');
      expect(moved('2026-01-13T23:45:33.123Z', 2026, 1, 16)).toBe('2026-01-15T23:45:33.123Z');
      expect(moved('2026-01-14T14:10:33.123Z', 2026, 1, 16)).toBe('2026-01-16T14:10:33.123Z');
    });

    inZone('only an exact midnight end moves to the closing midnight, even on a 23 or 25 hour day', () => {
      const midnight = new Date('2026-07-15T22:00:00.000Z');
      for (const [day, opening, closing] of [
        [picked(2026, 7, 16), '2026-07-15T22:00:00.000Z', '2026-07-16T22:00:00.000Z'],
        [picked(2026, 3, 29), '2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z'],
        [picked(2026, 10, 25), '2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z'],
      ] as const) {
        for (const type of ['clock_in', 'break_start'] as const)
          expect(applyDatePart(midnight, day, midnight, type).toISOString()).toBe(opening);
        for (const type of ['clock_out', 'break_end'] as const) {
          expect(applyDatePart(midnight, day, midnight, type).toISOString()).toBe(closing);
          for (const offset of [30_000, 60_000]) {
            const later = new Date(midnight.getTime() + offset);
            expect(applyDatePart(later, day, later, type).getTime()).toBe(Date.parse(opening) + offset);
          }
        }
      }
      const recordedSeconds = '2026-07-16T22:00:30.000Z';
      expect(applyDatePart(midnight, picked(2026, 7, 16), recordedSeconds, 'clock_out').toISOString()).toBe(
        '2026-07-16T22:00:00.000Z',
      );
      expect(applyDatePart(midnight, picked(2026, 7, 15), midnight, 'clock_out')).toBe(midnight);
    });

    inZone('a time moved across a clock change keeps its Berlin time', () => {
      expect(moved('2026-03-28T14:10:00.000Z', 2026, 3, 30)).toBe('2026-03-30T13:10:00.000Z');
      expect(moved('2026-10-24T13:10:00.000Z', 2026, 10, 26)).toBe('2026-10-26T14:10:00.000Z');
    });

    inZone('a time moved into the skipped hour goes forward by it', () => {
      expect(moved('2026-03-28T01:20:00.000Z', 2026, 3, 29)).toBe('2026-03-29T01:20:00.000Z');
    });

    inZone('a time moved into the repeated hour takes the UTC offset it was recorded at', () => {
      expect(moved('2026-10-24T00:20:00.000Z', 2026, 10, 25)).toBe('2026-10-25T00:20:00.000Z');
      expect(moved('2026-10-26T01:20:00.000Z', 2026, 10, 25)).toBe('2026-10-25T01:20:00.000Z');
    });

    inZone('the day a time already has keeps its recorded instant, in both repeated hours', () => {
      for (const recordedAt of ['2026-10-25T00:20:33.123Z', '2026-10-25T01:20:33.123Z'])
        expect(moved(recordedAt, 2026, 10, 25)).toBe(recordedAt);
    });

    inZone(
      'a time typed again elsewhere and moved back to its recorded minute is the recorded instant',
      () => {
        const recordedAt = '2026-10-25T01:20:33.123Z';
        const typedOnTheDayBefore = new Date('2026-10-24T00:20:00.000Z');
        expect(applyDatePart(typedOnTheDayBefore, picked(2026, 10, 25), recordedAt).toISOString()).toBe(
          recordedAt,
        );
      },
    );

    // 05:30 to 13:00 with a break from 06:10 to 06:30: over midnight in New York.
    inZone('a break of the same Berlin day is valid, and one after Berlin midnight is not', () => {
      const messageFor = (breakStart: string, breakEnd: string, clockOut: string) =>
        validateEntryDetailsTimeline({
          editedClockIn: new Date('2026-07-15T03:30:00.000Z'),
          editedClockOut: new Date(clockOut),
          displayedBreaks: [
            {
              key: 'break',
              breakStartEntry: null,
              breakEndEntry: null,
              breakStart: new Date(breakStart),
              breakEnd: new Date(breakEnd),
            },
          ],
          clockInDate: null,
          clockOutDate: null,
          isClockedOut: true,
        });
      const otherDay = 'Pausenzeiten müssen innerhalb desselben Tages liegen.';
      expect(
        messageFor('2026-07-15T04:10:00.000Z', '2026-07-15T04:30:00.000Z', '2026-07-15T11:00:00.000Z'),
      ).toBeNull();
      expect(
        messageFor('2026-07-15T12:00:00.000Z', '2026-07-15T12:30:00.000Z', '2026-07-15T14:00:00.000Z'),
      ).toBeNull();
      expect(
        messageFor('2026-07-15T22:10:00.000Z', '2026-07-15T22:30:00.000Z', '2026-07-15T23:00:00.000Z'),
      ).toBe(otherDay);
    });
  });

  describe(`the Verlauf on a device in ${zone}`, () => {
    test('reads whole Berlin days, also over both clock changes', () => {
      process.env.TZ = zone;
      expect(historyRange(picked(2026, 7, 1), picked(2026, 7, 15))).toEqual({
        from: '2026-06-30T22:00:00.000Z',
        to: '2026-07-15T21:59:59.999Z',
      });
      expect(historyRange(picked(2026, 3, 29), picked(2026, 3, 29))).toEqual({
        from: '2026-03-28T23:00:00.000Z',
        to: '2026-03-29T21:59:59.999Z',
      });
      expect(historyRange(picked(2026, 10, 25), picked(2026, 10, 25))).toEqual({
        from: '2026-10-24T22:00:00.000Z',
        to: '2026-10-25T22:59:59.999Z',
      });
    });

    // The date field passes a year of three or four digits on as typed.
    test('still answers a range for a year before 1000', () => {
      process.env.TZ = zone;
      for (const year of [2, 20, 202]) {
        const { from, to } = historyRange(picked(year, 7, 1), picked(2026, 7, 15));
        expect(Date.parse(from)).toBeLessThanOrEqual(0);
        expect(to).toBe('2026-07-15T21:59:59.999Z');
      }
    });

    // 31.12.9999 is how German business software writes "no end".
    test('answers a range up to 31.12.9999, and the exact end of every day before it', () => {
      process.env.TZ = zone;
      const openEnd = historyRange(picked(2026, 7, 1), picked(9999, 12, 31));
      expect(openEnd.from).toBe('2026-06-30T22:00:00.000Z');
      expect(Date.parse(openEnd.to)).toBeGreaterThanOrEqual(Date.parse('9998-12-31T00:00:00.000Z'));
      expect(historyRange(picked(2026, 7, 1), picked(9999, 12, 30)).to).toBe('9999-12-30T22:59:59.999Z');
    });
  });
}
