import { afterEach, describe, expect, test } from 'bun:test';
import {
  formatBerlin,
  formatBerlinDateTime,
  formatBerlinTime,
  formatDayRange,
  formatLocalCalendarDay,
  formatGermanDate,
  formatGermanDateRange,
  parseIsoLocalDate,
  toLocalDateString,
  type BerlinLabelStyle,
} from './utils';

// The component copies these helpers replaced on 2026-10-01, kept here as the
// reference: the home must render the same text for every input they handled.
const dayOptions = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
const replacedCopies = {
  formatDate: (value: string): string =>
    new Date(`${value}T00:00:00`).toLocaleDateString('de-DE', dayOptions),
  formatBerlinDateTime: (value: string): string =>
    new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Europe/Berlin',
    }).format(new Date(value)),
  isoToLocalDate: (value: string): Date | undefined => {
    if (!value) return undefined;
    const [year, month, day] = value.split('-').map(Number);
    if (year === undefined || month === undefined || day === undefined) return undefined;
    return new Date(year, month - 1, day);
  },
};

describe('formatGermanDate', () => {
  test('renders a calendar date like the replaced copies', () => {
    expect(formatGermanDate('2026-09-13')).toBe('13.09.2026');
    for (const date of ['2026-09-13', '2026-01-01', '2026-03-29', '2026-12-31']) {
      expect(formatGermanDate(date)).toBe(replacedCopies.formatDate(date));
    }
  });

  test("renders a timestamp's Berlin day", () => {
    expect(formatGermanDate('2026-09-13T08:15:00.000Z')).toBe('13.09.2026');
    expect(formatGermanDate('2026-09-12T23:30:00+00:00')).toBe('13.09.2026');
  });

  test('renders the placeholder for a missing value only when one is given', () => {
    expect(formatGermanDate(null, { empty: '—' })).toBe('—');
    expect(formatGermanDate(undefined, { empty: '—' })).toBe('—');
    expect(formatGermanDate('', { empty: '—' })).toBe('—');
    expect(formatGermanDate('2026-09-13', { empty: '—' })).toBe('13.09.2026');
    expect(formatGermanDate('')).toBe('');
  });
});

describe('date-time formatters', () => {
  const timestamps = ['2026-09-13T08:15:00.000Z', '2026-09-13T00:00:00.000Z', '2026-03-29T01:30:00.000Z'];

  test('formatBerlinDateTime renders the Berlin wall clock', () => {
    expect(formatBerlinDateTime('2026-09-13T22:30:00.000Z')).toBe('14.09.2026, 00:30');
    for (const timestamp of timestamps) {
      expect(formatBerlinDateTime(timestamp)).toBe(replacedCopies.formatBerlinDateTime(timestamp));
    }
  });
});

// A server renders in UTC and a browser in any zone: the labels stay on Berlin's calendar and clock.
describe('date labels outside Berlin', () => {
  // Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
  const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  afterEach(() => {
    process.env.TZ = zoneBefore;
  });

  for (const zone of ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    test(`renders Berlin's day and wall clock in ${zone}`, () => {
      process.env.TZ = zone;
      expect(new Date('2026-09-12T23:30:00.000Z').getTimezoneOffset()).not.toBe(-120);
      expect(formatGermanDate('2026-09-12T23:30:00.000Z')).toBe('13.09.2026');
      expect(formatGermanDate('2026-09-13')).toBe('13.09.2026');
      expect(formatBerlinDateTime('2026-09-12T23:30:00.000Z')).toBe('13.09.2026, 01:30');
      expect(formatBerlinTime('2026-03-29T01:30:00.000Z')).toBe('03:30');
    });
  }
});

describe('parseIsoLocalDate', () => {
  test('parses a calendar date as local midnight, like the replaced copies', () => {
    for (const value of ['2026-09-13', '2026-01-01', '2026-12-31']) {
      expect(parseIsoLocalDate(value)).toEqual(replacedCopies.isoToLocalDate(value));
    }
    expect(parseIsoLocalDate('2026-09-13')).toEqual(new Date(2026, 8, 13));
  });

  test('returns no date for an empty or incomplete value', () => {
    expect(parseIsoLocalDate('')).toBeUndefined();
    expect(parseIsoLocalDate('2026-09')).toBeUndefined();
    expect(parseIsoLocalDate('kein Datum')).toBeUndefined();
  });

  test('keeps a year below 100 instead of reading it as 19xx', () => {
    const date = parseIsoLocalDate('0026-12-10');
    expect(date?.getFullYear()).toBe(26);
    expect(date?.getHours()).toBe(0);
    if (date) expect(toLocalDateString(date)).toBe('0026-12-10');
  });

  test('round-trips with toLocalDateString', () => {
    const date = parseIsoLocalDate('2026-09-13');
    expect(date).toBeDefined();
    if (date) expect(toLocalDateString(date)).toBe('2026-09-13');
    expect(toLocalDateString(new Date(202, 0, 1))).toBe('0202-01-01');
  });
});

describe('formatGermanDateRange', () => {
  test('renders one day once and several days as a range', () => {
    expect(formatGermanDateRange('2026-09-13', '2026-09-13')).toBe('13.09.2026');
    expect(formatGermanDateRange('2026-09-13', '2026-09-15')).toBe('13.09.2026 – 15.09.2026');
    expect(formatGermanDateRange('2026-12-30', '2027-01-02')).toBe('30.12.2026 – 02.01.2027');
  });
});

describe('formatDayRange', () => {
  test('joins days of one month with an unspaced en dash and names the month once', () => {
    expect(formatDayRange({ day: 12, month: 'Januar' }, { day: 18, month: 'Januar' }, 'names')).toBe(
      '12.–18. Januar',
    );
    expect(formatDayRange({ day: '12', month: '01' }, { day: '16', month: '01' }, 'numbers')).toBe(
      '12.–16.01.',
    );
  });

  test('keeps each month across two months', () => {
    expect(formatDayRange({ day: 29, month: 'Dezember' }, { day: 4, month: 'Januar' }, 'names')).toBe(
      '29. Dezember – 4. Januar',
    );
    expect(formatDayRange({ day: '29', month: '12' }, { day: '02', month: '01' }, 'numbers')).toBe(
      '29.12.–02.01.',
    );
  });
});

describe('formatBerlinTime', () => {
  test('renders the Berlin wall clock with two-digit hours and minutes', () => {
    expect(formatBerlinTime('2026-09-13T06:05:00.000Z')).toBe('08:05');
    expect(formatBerlinTime('2026-01-13T06:05:00.000Z')).toBe('07:05');
    expect(formatBerlinTime(new Date('2026-09-13T22:30:00.000Z'))).toBe('00:30');
  });

  test('keeps the Berlin hour across the daylight-saving switch', () => {
    expect(formatBerlinTime('2026-03-29T00:59:00.000Z')).toBe('01:59');
    expect(formatBerlinTime('2026-03-29T01:00:00.000Z')).toBe('03:00');
  });
});

describe('formatBerlin', () => {
  const instants = [
    '2026-09-03T08:15:00.000Z',
    '2026-09-03T22:30:00.000Z',
    '2026-03-29T00:59:00.000Z',
    '2026-03-29T01:00:00.000Z',
    '2026-10-25T00:30:00.000Z',
    '2026-12-31T23:30:00.000Z',
  ];
  // The inline copies the styles replaced on 2026-10-16, pinned to Berlin:
  // each style renders the same text for every instant.
  const replacedOptions: Record<BerlinLabelStyle, Intl.DateTimeFormatOptions> = {
    date: { day: '2-digit', month: '2-digit', year: 'numeric' },
    shortYearDate: { day: '2-digit', month: '2-digit', year: '2-digit' },
    compactDate: { day: 'numeric', month: 'numeric', year: '2-digit' },
    longDate: { dateStyle: 'long' },
    fullDate: { dateStyle: 'full' },
    weekdayDayMonth: { weekday: 'short', day: '2-digit', month: '2-digit' },
    weekdayDate: { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' },
    longWeekdayDate: { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' },
    monthYear: { month: 'long', year: 'numeric' },
    shortMonthYear: { month: 'short', year: 'numeric' },
    shortMonth: { month: 'short' },
    time: { hour: '2-digit', minute: '2-digit' },
    dayMonthTime: { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' },
    shortDateTime: { dateStyle: 'short', timeStyle: 'short' },
    dateTime: { dateStyle: 'medium', timeStyle: 'short' },
    dateTimeWithZone: { dateStyle: 'medium', timeStyle: 'long' },
    weekdayDateTime: {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
    longWeekdayDateTime: {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
  };

  test('every style renders the Berlin wall clock like the replaced copy', () => {
    const isStyle = (key: string): key is BerlinLabelStyle => key in replacedOptions;
    for (const style of Object.keys(replacedOptions).filter(isStyle)) {
      const reference = new Intl.DateTimeFormat('de-DE', {
        ...replacedOptions[style],
        timeZone: 'Europe/Berlin',
      });
      // formatBerlin sets the comma after a weekday itself, so it renders the
      // same text where the platform's ICU drops it.
      const expected = (instant: string): string => {
        const text = reference.format(new Date(instant));
        return 'weekday' in replacedOptions[style] ? text.replace(/^(\S+?),? /, '$1, ') : text;
      };
      for (const instant of instants) {
        expect(formatBerlin(instant, style), `${style} ${instant}`).toBe(expected(instant));
        expect(formatBerlin(new Date(instant), style)).toBe(expected(instant));
      }
    }
  });

  test('renders the sample text of each style on every platform', () => {
    // Exact text, so a platform's ICU that renders a style differently fails
    // here: some builds drop the comma after an abbreviated weekday.
    const samples: Record<BerlinLabelStyle, string> = {
      date: '03.09.2026',
      shortYearDate: '03.09.26',
      compactDate: '3.9.26',
      longDate: '3. September 2026',
      fullDate: 'Donnerstag, 3. September 2026',
      weekdayDayMonth: 'Do., 03.09.',
      weekdayDate: 'Do., 03.09.2026',
      longWeekdayDate: 'Donnerstag, 03.09.2026',
      monthYear: 'September 2026',
      shortMonthYear: 'Sept. 2026',
      shortMonth: 'Sep',
      time: '10:15',
      dayMonthTime: '03.09., 10:15',
      shortDateTime: '03.09.26, 10:15',
      dateTime: '03.09.2026, 10:15',
      dateTimeWithZone: '03.09.2026, 10:15:00 MESZ',
      weekdayDateTime: 'Do., 03.09.2026, 10:15',
      longWeekdayDateTime: 'Donnerstag, 03.09.2026, 10:15',
    };
    const isStyle = (key: string): key is BerlinLabelStyle => key in samples;
    for (const style of Object.keys(samples).filter(isStyle)) {
      expect(formatBerlin('2026-09-03T08:15:00.000Z', style), style).toBe(samples[style]);
    }
  });

  test('a calendar date renders as that date, like the noon and local-midnight copies', () => {
    for (const date of ['2026-01-01', '2026-03-29', '2026-09-03', '2026-10-25', '2026-12-31']) {
      expect(formatBerlin(date, 'date')).toBe(formatGermanDate(date));
      expect(formatBerlin(date, 'monthYear')).toBe(
        new Intl.DateTimeFormat('de-DE', {
          month: 'long',
          year: 'numeric',
          timeZone: 'Europe/Berlin',
        }).format(new Date(`${date}T12:00:00.000Z`)),
      );
    }
  });

  test('a local calendar day keeps its own day', () => {
    const localMidnight = new Date(2026, 8, 3);
    expect(formatLocalCalendarDay(localMidnight, 'compactDate')).toBe(
      localMidnight.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: '2-digit' }),
    );
    expect(formatLocalCalendarDay(localMidnight, 'shortMonthYear')).toBe('Sept. 2026');
    expect(formatLocalCalendarDay(new Date(2026, 8, 3, 23, 59), 'date')).toBe('03.09.2026');
  });
});
