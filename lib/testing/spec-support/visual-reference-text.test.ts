// Rule test: a visual reference of a week that moves with the run day reads the same on every run day.
import { addLocalDays, getLocalWeekday } from '@werkflow/domain/berlin';
import { expect, test } from 'bun:test';
import { WEEKDAY_SHORT } from '../../calendar/board-layout';
import { formatDateDisplay } from '../../calendar/header-labels';
import { calendarAnchorDate } from '../../calendar/navigation';
import { getHolidayName, HOLIDAY_REGIONS } from '../../personnel/holidays';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets } from '../../personnel/targets';
import { formatDuration } from '../../time-tracking/helpers';
import { formatBerlin } from '../../utils';
import { computeWeekLabel } from '../../time-tracking/weekly';
import { weekLabel, weeksScope } from '../../weekly-numbers/format';
import { BOARD_DATES, DATE_SEGMENTS, standInPatterns } from '../../../tests/audit/support/visual-references';

function standIn(text: string, calendarWeek: boolean): string {
  let next = text;
  for (const [source, replacement] of standInPatterns(calendarWeek))
    next = next.replace(new RegExp(source, 'g'), replacement);
  return next;
}

const monday = standIn('2026-08-07', false);
const sunday = addLocalDays(monday, 6);
const week = weekLabel({ weekStart: monday, lastDay: sunday });
const fullWeek = formatDateDisplay(calendarAnchorDate(monday), 'week', 1);

test('the weekday and every date stand-in name the same Monday', () => {
  expect(monday).toBe('2026-01-12');
  expect(getLocalWeekday(monday)).toBe(0);
  const date = formatBerlin(monday, 'date');
  const long = formatBerlin(monday, 'longDate');
  const abbreviated = long.replace('Januar', 'Jan.');
  for (const calendar of [false, true]) {
    expect(standIn('Freitag, 7.8.26', calendar)).toBe(`Montag, ${formatBerlin(monday, 'shortYearDate')}`);
    expect(standIn('Freitag, 7. August 2026', calendar)).toBe(
      formatDateDisplay(calendarAnchorDate(monday), 'day', 1),
    );
    expect(standIn('7. Aug. 2026 | 7. August | 7. Aug. | August 2026', calendar)).toBe(
      [abbreviated, long.slice(0, -5), abbreviated.slice(0, -5), formatBerlin(monday, 'monthYear')].join(
        ' | ',
      ),
    );
    expect(standIn('Sept. 2027', calendar)).toBe(formatBerlin(monday, 'shortMonthYear'));
    expect(standIn('7.8.2026 | 7.8. | 08.2026 | 2026-08-07', calendar)).toBe(
      [date, date.slice(0, 6), date.slice(3), monday].join(' | '),
    );
  }
});

test('segmented date fields show the same Monday as a single date string', () => {
  const { year, month, day } = DATE_SEGMENTS;
  expect(`${year}-${month}-${day}`).toBe(monday);
});

test('every board heading shows its day of the week, with no public holiday in any region', () => {
  for (const [offset, weekday] of WEEKDAY_SHORT.entries()) {
    const date = addLocalDays(monday, offset);
    expect(BOARD_DATES[weekday]).toBe(formatBerlin(date, 'date').slice(0, 6));
    for (const region of HOLIDAY_REGIONS)
      expect(getHolidayName(region, date), `${region} ${date}`).toBeNull();
  }
});

test('the week label of the calendar header reads alike for every week', () => {
  const labels = [
    '6.–12. April 2027 · KW 14',
    '30. März – 5. April 2026 · KW 14',
    '28. Dezember – 3. Januar 2027 · KW 53',
    '6.–19. April 2027 · KW 14–15',
  ];
  expect(labels.map((label) => standIn(label, true))).toEqual(labels.map(() => fullWeek));
});

test('the compact week range of the phone header reads alike for every Monday of a year', () => {
  const ranges = new Set<string>();
  for (let offset = 0; offset < 53; offset += 1) {
    const start = new Date(2026, 9, 26 + offset * 7);
    ranges.add(standIn(formatDateDisplay(start, 'week', 1, true), true));
  }
  expect([...ranges]).toEqual([`${week.range} · ${week.title}`]);
});

test('probe: without the week patterns the clock text splits a range, so the stand-in moves with the run day', () => {
  expect(standIn('6.–12. April 2027', false)).toBe(`6.–${formatBerlin(monday, 'longDate')}`);
  expect(standIn('30. März – 5. April 2026', false)).toBe(
    `${formatBerlin(monday, 'longDate').slice(0, -5)} – ${formatBerlin(monday, 'longDate')}`,
  );
});

test('the observer and the second theme keep both ends of a normalized week', () => {
  for (const label of [fullWeek, week.range]) expect(standIn(label, true)).toBe(label);
});

// The Wochenzahlen (`/kennzahlen`) show the last 12 weeks before the run day,
// so their labels move every week too. Their format („KW 9“, „23.02.–01.03.“)
// appears outside the calendar too.
test('the week labels of the Wochenzahlen read alike for every week and every day of the running week', () => {
  const shown = new Set<string>();
  // Two years of Mondays: the year end with a week 53 (28.12.2026), a month end and the leap day 2028-02-29.
  for (let offset = 0; offset < 106; offset += 1) {
    const weekStart = addLocalDays('2026-01-05', offset * 7);
    for (let day = 0; day < 7; day += 1) {
      const running = { weekStart, lastDay: addLocalDays(weekStart, day) };
      const { title, range } = weekLabel(running);
      const scope = weeksScope([{ weekStart: addLocalDays(weekStart, -77), lastDay: weekStart }, running]);
      // The text nodes the desktop table, the phone's panels and the line below the page title render.
      for (const text of [title, range, `${range} bis jetzt`, scope ?? '']) shown.add(standIn(text, false));
    }
  }
  expect([...shown].toSorted()).toEqual([
    week.range,
    `${week.range} bis jetzt`,
    `Die ganze Firma, ${week.title} bis ${week.title}, ${week.range} bis jetzt · nie für einzelne Personen`,
    week.title,
  ]);
});

test('the Zeiterfassung week reads alike for every week, inside one month and across two', () => {
  const shown = new Set<string>();
  for (let offset = 0; offset < 106; offset += 1) {
    const { dateRange } = computeWeekLabel(new Date(`${addLocalDays('2026-01-05', offset * 7)}T12:00:00Z`));
    shown.add(standIn(dateRange, false));
  }
  expect([...shown]).toEqual([`Diese Woche (${week.range})`]);
});

// The test people join on the run day, so the target of their first week counts from it. The week
// chart shows it as one text (lib/ui/zeiterfassung-target-stale.test.tsx).
test('the week target of the Zeiterfassung reads alike on every run day', () => {
  const dates = WEEKDAY_SHORT.map((_, offset) => addLocalDays(monday, offset));
  const totals = dates.map((entryDate) =>
    resolveDailyTargets(dates, {
      schedules: [],
      conditions: [],
      calendar: EMPTY_HOLIDAY_CALENDAR,
      employment: { entryDate, exitDate: null, earlier: [] },
    }).reduce((sum, { targetMinutes }) => sum + targetMinutes, 0),
  );
  expect(totals).toEqual([2400, 1920, 1440, 960, 480, 0, 0]);
  const shown = [...totals, 30, 450, 2310].map((minutes) => `Soll: ${formatDuration(minutes)}`);
  expect(shown).toContain('Soll: 0 Min.');
  expect(shown).toContain('Soll: 7 Std. 30 Min.');
  expect(new Set(shown.map((text) => standIn(text, false)))).toEqual(new Set(['Soll: 40 Std.']));
});

test('a year alone in its text reads alike in every year, and a number beside words stays', () => {
  expect(['2026', '2027', '2031'].map((year) => standIn(year, false))).toEqual(['2026', '2026', '2026']);
  for (const text of ['2027 Stück', '1500', '20271']) expect(standIn(text, false)).toBe(text);
});

// The database numbers a service case, an Anlage, an offer or a request with the year of its
// creation (`SRV-2027-001`), so a reference seeded on a date look-ahead's later year shows it (#1088).
test('a record number the database issues reads alike in every year', () => {
  const numbers = ['SRV-2027-001', 'ANL-2026-004', 'WDV-2028-012', 'ANF-2026-0301', 'A-2027-1000'];
  expect(numbers.map((number) => standIn(`${number} · 1 Anlage`, false))).toEqual([
    'SRV-2026-001 · 1 Anlage',
    'ANL-2026-004 · 1 Anlage',
    'WDV-2026-012 · 1 Anlage',
    'ANF-2026-0301 · 1 Anlage',
    'A-2026-1000 · 1 Anlage',
  ]);
  // A manufacturer's serial number keeps its digits.
  expect(standIn('VA-21-448812', false)).toBe('VA-21-448812');
});
