import 'server-only';

import { getCachedOrganizationCalendar, getCachedOrganizationSettings } from '@/lib/data/cached';
import { getTimeEntries } from '@/lib/time-tracking/entry-read-actions';
import { getChangeRequestsForEntries } from '@/lib/time-tracking/review-actions';
import { completeCalendarEntryRead } from '@/lib/calendar/entry-read';
import { getPlanningEntries } from '@/lib/planning/actions';
import { getCalendarBoardContext } from '@/lib/calendar/board-actions';
import { getSicknessCalendarEntries } from '@/lib/sickness/actions';
import { getVacationCalendarEntries } from '@/lib/vacation/calendar-actions';
import { toCalendarJob } from '@/lib/planning/view-model';
import type { CalendarContainerProps, CalendarView } from '@/components/kalender/calendar-container';
import type { CalendarInitialData } from '@/components/kalender/use-calendar-range-data';
import { readUndatedJobs } from '@/lib/calendar/calendar-undated-read';
import { firstCalendarView, type CalendarFetchRange } from '@/lib/calendar/navigation';
import {
  getBerlinDayFetchRange,
  getBerlinWeekFetchRange,
  getBerlinMonthFetchRange,
} from '@/lib/calendar/business-range';
import { getCalendarPreferencesForPage } from '@/lib/calendar/preferences-server';
import type { CalendarPreferences } from '@/lib/calendar/preferences';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { getOrgMembersForUser } from '@/lib/members/queries';
import type { MemberListEntry } from '@/lib/members/profile-name';
import { addLocalDays } from '@werkflow/domain/berlin';

/** The calendar's first render, or which read kept it from rendering. */
export type CalendarPageRead =
  | { kind: 'ready'; props: CalendarContainerProps }
  | { kind: 'preferences_failed' }
  | { kind: 'members_failed' }
  | { kind: 'window_failed' };

/** The window the landing view renders: the week board's horizon, the month, or the day plus the previous day. */
function landingFetchWindow(
  landingView: CalendarView,
  businessDate: string,
  horizonWeeks: CalendarPreferences['horizonWeeks'],
) {
  return landingView === 'week'
    ? getBerlinWeekFetchRange(businessDate, horizonWeeks)
    : landingView === 'month'
      ? getBerlinMonthFetchRange(businessDate)
      : {
          ...getBerlinDayFetchRange(businessDate),
          fromIso: addLocalDays(businessDate, -1),
          toIso: businessDate,
        };
}

/** The members the caller may see: every member for a manager, otherwise only the caller; null on a failed read. */
async function readCalendarMembers(
  activeOrgId: string,
  userId: string,
  isAdminOrManager: boolean,
): Promise<MemberListEntry[] | null> {
  const membersRead = await getOrgMembersForUser(activeOrgId, userId);
  if (!membersRead.success) return null;
  if (isAdminOrManager) {
    return membersRead.members;
  }
  return membersRead.members.filter((member) => member.user_id === userId);
}

/** Every read of the first render, started together for one window. */
async function readCalendarWindow({
  activeOrgId,
  userId,
  isAdminOrManager,
  range,
  fromIso,
  toIso,
}: {
  activeOrgId: string;
  userId: string;
  isAdminOrManager: boolean;
  range: CalendarFetchRange;
  fromIso: string;
  toIso: string;
}) {
  const dates = { from: fromIso, to: toIso };
  const [
    entriesResult,
    members,
    jobsResult,
    organizationSettings,
    holidayCalendar,
    vacationResult,
    sicknessResult,
    boardResult,
    undatedJobs,
  ] = await Promise.all([
    completeCalendarEntryRead(
      getTimeEntries({
        organizationId: activeOrgId,
        from: range.start.toISOString(),
        to: range.end.toISOString(),
      }),
      getChangeRequestsForEntries,
    ),
    readCalendarMembers(activeOrgId, userId, isAdminOrManager),
    getPlanningEntries(fromIso, toIso),
    getCachedOrganizationSettings(activeOrgId),
    getCachedOrganizationCalendar(activeOrgId),
    getVacationCalendarEntries(dates),
    getSicknessCalendarEntries(dates),
    getCalendarBoardContext({ organizationId: activeOrgId, fromDate: fromIso, toDate: toIso }),
    isAdminOrManager ? readUndatedJobs(activeOrgId) : undefined,
  ]);
  return {
    undatedJobs,
    entriesResult,
    members,
    jobsResult,
    organizationSettings,
    holidayCalendar,
    vacationResult,
    sicknessResult,
    boardResult,
  };
}

/**
 * Initial data carries the same official plus provisional projection and the
 * same pending-correction badges as every later client read (PF-06).
 */
function calendarInitialData(
  range: CalendarFetchRange,
  {
    entriesResult,
    jobsResult,
    vacationResult,
    sicknessResult,
    boardResult,
  }: Awaited<ReturnType<typeof readCalendarWindow>>,
): CalendarInitialData {
  return {
    range,
    ...(entriesResult.success
      ? { entries: entriesResult.entries, changeRequestMap: entriesResult.changeRequestMap }
      : {}),
    ...(jobsResult.success ? { jobs: jobsResult.entries.map(toCalendarJob) } : {}),
    ...(vacationResult.success ? { vacation: vacationResult.entries } : {}),
    ...(sicknessResult.success ? { sickness: sicknessResult.entries } : {}),
    ...(boardResult.success
      ? {
          board: {
            rows: boardResult.rows,
            days: boardResult.days,
            dispatch: boardResult.dispatch,
            materialDemandJobIds: boardResult.materialDemandJobIds,
            rowlessAssignees: boardResult.rowlessAssignees,
          },
        }
      : {}),
  };
}

/**
 * The calendar's first render for one caller and Berlin date: `/kalender` and
 * the office's start page read it the same way. The prefetched window is the
 * landing view's, computed from Berlin wall time rather than the server
 * process timezone (PF-17); the client reads again only when its own window
 * differs.
 */
export async function readCalendarPage({
  activeOrgId,
  userId,
  currentUserRole,
  businessDate,
}: {
  activeOrgId: string;
  userId: string;
  currentUserRole: OrgRole;
  businessDate: string;
}): Promise<CalendarPageRead> {
  const isAdminOrManager = canDoOfficeWork(currentUserRole);
  // The landing view is the user's saved view, else the Plantafel for managers
  // and the day for employees (P1-24a, D1); the prefetch covers its window.
  let preferences: CalendarPreferences;
  try {
    preferences = await getCalendarPreferencesForPage(activeOrgId, userId);
  } catch (error) {
    logError('kalender.page.preferences_read_failed', error);
    return { kind: 'preferences_failed' };
  }
  const landingView = preferences.view ?? firstCalendarView(isAdminOrManager);
  const window = landingFetchWindow(landingView, businessDate, preferences.horizonWeeks);
  const range = { start: window.start, end: window.end };
  // A cached reader throws when it fails (lib/data/cached.ts): the calendar shows the failure with
  // a retry, and the rest of the page stays, such as the tasks beside it on the office start.
  let reads: Awaited<ReturnType<typeof readCalendarWindow>>;
  try {
    reads = await readCalendarWindow({
      activeOrgId,
      userId,
      isAdminOrManager,
      range,
      fromIso: window.fromIso,
      toIso: window.toIso,
    });
  } catch (error) {
    logError('kalender.page.window_read_failed', error);
    return { kind: 'window_failed' };
  }
  const { members, organizationSettings, holidayCalendar } = reads;
  if (!members) return { kind: 'members_failed' };

  return {
    kind: 'ready',
    props: {
      organizationId: activeOrgId,
      currentUserId: userId,
      currentUserRole,
      isAdminOrManager,
      members,
      organizationSettings,
      holidayCalendar,
      ...(reads.undatedJobs !== undefined && { undatedJobs: reads.undatedJobs }),
      initialData: calendarInitialData(range, reads),
      initialDate: businessDate,
      initialPreferences: preferences,
      initialView: landingView,
    },
  };
}
