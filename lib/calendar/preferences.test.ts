import { describe, expect, test } from 'bun:test';
import {
  CALENDAR_FILTER_RESET,
  changedCalendarPreferences,
  DEFAULT_CALENDAR_PREFERENCES,
  readCalendarPreferences,
  resolveShowActualTime,
  shownCalendarPreferences,
  type CalendarPreferences,
} from './preferences';

describe('calendar preferences', () => {
  test('reads defaults for missing, damaged and foreign JSON', () => {
    expect(readCalendarPreferences(null)).toEqual(DEFAULT_CALENDAR_PREFERENCES);
    expect(readCalendarPreferences('nonsense')).toEqual(DEFAULT_CALENDAR_PREFERENCES);
    expect(readCalendarPreferences({ auftraege: { visibleColumns: ['title'] } })).toEqual(
      DEFAULT_CALENDAR_PREFERENCES,
    );
  });

  test('keeps valid fields and replaces invalid ones field by field', () => {
    const preferences = readCalendarPreferences({
      calendar: {
        horizonWeeks: 6,
        density: 'loud',
        hideWeekends: true,
        search: 'Heizung',
        dispatchStates: ['rueckfrage', 'bogus'],
        view: 'week',
      },
    });
    expect(preferences).toEqual({
      ...DEFAULT_CALENDAR_PREFERENCES,
      horizonWeeks: 6,
      hideWeekends: true,
      search: 'Heizung',
      view: 'week',
    });
  });

  test('an employee keeps only the choices their own toolbar offers', () => {
    const office: CalendarPreferences = {
      view: 'week',
      horizonWeeks: 4,
      density: 'comfortable',
      hideWeekends: true,
      showActualTime: false,
      showJobs: false,
      memberUserIds: ['colleague'],
      teamIds: ['team'],
      dispatchStates: ['rueckfrage'],
      onlyConflicts: true,
      search: 'Heizung',
    };
    expect(shownCalendarPreferences(office, true)).toEqual(office);
    expect(shownCalendarPreferences(office, false)).toEqual({
      ...DEFAULT_CALENDAR_PREFERENCES,
      view: 'week',
      showJobs: false,
    });
  });

  test('an employee never overwrites the filters kept for a return to the office', () => {
    const office: CalendarPreferences = {
      ...DEFAULT_CALENDAR_PREFERENCES,
      memberUserIds: ['colleague'],
      search: 'Heizung',
    };
    const update = { ...CALENDAR_FILTER_RESET, view: 'day', showJobs: false } as const;
    expect(changedCalendarPreferences(office, update, false)).toEqual({
      ...office,
      view: 'day',
      showJobs: false,
    });
    expect(changedCalendarPreferences(office, update, true)).toEqual({
      ...DEFAULT_CALENDAR_PREFERENCES,
      view: 'day',
      showJobs: false,
    });
  });

  test('actual time follows the horizon until the user chooses', () => {
    expect(resolveShowActualTime({ showActualTime: null, horizonWeeks: 1 })).toBe(true);
    expect(resolveShowActualTime({ showActualTime: null, horizonWeeks: 2 })).toBe(false);
    expect(resolveShowActualTime({ showActualTime: true, horizonWeeks: 6 })).toBe(true);
  });
});
