import { DEFAULT_BOARD_DENSITY } from './board-layout';
import { z } from '@/lib/zod';
import type { Json } from '@werkflow/database-types';
import { isJsonRecord } from '@/lib/supabase/json';

/**
 * Per-user calendar preferences (P1-24a, criterion 20), stored under the
 * `calendar` key of `organization_user_preferences.preferences` beside the
 * Aufträge column preferences. Parsing is lenient on purpose: an old or
 * damaged value falls back field by field to the defaults, so a preference
 * can never break the calendar.
 */

export const CALENDAR_HORIZON_WEEKS = [1, 2, 4, 6] as const;

export const CALENDAR_DISPATCH_FILTERS = [
  'nicht_gesendet',
  'ausstehend',
  'bestaetigt',
  'rueckfrage',
  'nicht_moeglich',
] as const;

export const calendarPreferencesSchema = z.object({
  view: z.enum(['day', 'week', 'month']).nullable(),
  horizonWeeks: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(6)]),
  density: z.enum(['compact', 'comfortable']),
  hideWeekends: z.boolean(),
  /** null follows the horizon: on for one week, off for longer horizons. */
  showActualTime: z.boolean().nullable(),
  showJobs: z.boolean(),
  /** null means every member; a list is the explicit selection. */
  memberUserIds: z.array(z.string().max(64)).max(500).nullable(),
  teamIds: z.array(z.string().max(64)).max(100),
  dispatchStates: z.array(z.enum(CALENDAR_DISPATCH_FILTERS)).max(5),
  onlyConflicts: z.boolean(),
  search: z.string().max(120),
});

export type CalendarPreferences = z.infer<typeof calendarPreferencesSchema>;

export const DEFAULT_CALENDAR_PREFERENCES: CalendarPreferences = {
  view: null,
  horizonWeeks: 1,
  density: DEFAULT_BOARD_DENSITY,
  hideWeekends: false,
  showActualTime: null,
  showJobs: true,
  memberUserIds: null,
  teamIds: [],
  dispatchStates: [],
  onlyConflicts: false,
  search: '',
};

/** The member, team, dispatch, conflict and search filters at their defaults; view and layout stay. */
export const CALENDAR_FILTER_RESET = {
  memberUserIds: DEFAULT_CALENDAR_PREFERENCES.memberUserIds,
  teamIds: DEFAULT_CALENDAR_PREFERENCES.teamIds,
  dispatchStates: DEFAULT_CALENDAR_PREFERENCES.dispatchStates,
  onlyConflicts: DEFAULT_CALENDAR_PREFERENCES.onlyConflicts,
  search: DEFAULT_CALENDAR_PREFERENCES.search,
} satisfies Partial<CalendarPreferences>;

/**
 * What the calendar applies. An employee's toolbar offers only the view and the jobs layer, so a filter, a horizon
 * or hidden weekends kept from an earlier office role would hide their own visits with no way back. The stored
 * document keeps them for a return to the office.
 */
export function shownCalendarPreferences(
  stored: CalendarPreferences,
  isAdminOrManager: boolean,
): CalendarPreferences {
  if (isAdminOrManager) return stored;
  return { ...DEFAULT_CALENDAR_PREFERENCES, view: stored.view, showJobs: stored.showJobs };
}

/** The document after a change. An employee can change only what their calendar applies. */
export function changedCalendarPreferences(
  stored: CalendarPreferences,
  update: Partial<CalendarPreferences>,
  isAdminOrManager: boolean,
): CalendarPreferences {
  if (isAdminOrManager) return { ...stored, ...update };
  return { ...stored, view: update.view ?? stored.view, showJobs: update.showJobs ?? stored.showJobs };
}

const CALENDAR_KEY = 'calendar';

/** Field-by-field lenient read: every invalid field takes its default. */
export function readCalendarPreferences(preferences: Json | null | undefined): CalendarPreferences {
  if (!isJsonRecord(preferences)) return DEFAULT_CALENDAR_PREFERENCES;
  const stored = preferences[CALENDAR_KEY];
  if (!isJsonRecord(stored)) return DEFAULT_CALENDAR_PREFERENCES;
  const result: Record<string, unknown> = { ...DEFAULT_CALENDAR_PREFERENCES };
  for (const [key, fieldSchema] of Object.entries(calendarPreferencesSchema.shape)) {
    const parsed = fieldSchema.safeParse(stored[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return calendarPreferencesSchema.parse(result);
}

/** Where the calendar preferences live in the preference document; the save sets only this key. */
export const CALENDAR_PREFERENCE_PATH = [CALENDAR_KEY];

/** The actual-time toggle's effective value when the user has not chosen one. */
export function resolveShowActualTime(
  preferences: Pick<CalendarPreferences, 'showActualTime' | 'horizonWeeks'>,
): boolean {
  return preferences.showActualTime ?? preferences.horizonWeeks === 1;
}
