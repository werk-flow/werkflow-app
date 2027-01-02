'use client';

import { useMemo } from 'react';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import { boardMemberId, type BoardPeople } from '@/lib/calendar/board-model';
import {
  boardTeamsOf,
  scopedEntries,
  scopedJobs,
  scopedMembers,
  scopedParkedJobs,
} from '@/lib/calendar/member-scope';
import { resolveShowActualTime, type CalendarPreferences } from '@/lib/calendar/preferences';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';
import type { CalendarJob } from '@/lib/jobs/types';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { memberDisplayName, type CalendarMember } from './members';

function teamChoices(members: CalendarMember[], boardRows: CalendarBoardRow[]) {
  const choices = new Map(
    members.map((member) => [
      member.user_id,
      { id: member.user_id, name: memberDisplayName(member), email: member.email },
    ]),
  );
  for (const row of boardRows) {
    const id = boardMemberId(row.employeeRecordId, row.userId);
    choices.set(id, { id, name: row.displayName, email: choices.get(id)?.email ?? '' });
  }
  return [...choices.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/**
 * What the views draw after the member scope: null in the preferences means
 * everyone; a caller without the manager role sees only their own records.
 */
export function useCalendarViewScope({
  view,
  preferences,
  showWorkingHours,
  entries,
  calendarJobs,
  parkedJobs,
  todayIso,
  members,
  boardRows,
  people,
  isAdminOrManager,
  currentUserId,
}: {
  view: CalendarNavigationView;
  preferences: CalendarPreferences;
  showWorkingHours: boolean;
  entries: TimeEntry[];
  calendarJobs: CalendarJob[];
  parkedJobs: CalendarJob[];
  todayIso: string;
  members: CalendarMember[];
  boardRows: CalendarBoardRow[];
  people: BoardPeople;
  isAdminOrManager: boolean;
  currentUserId: string;
}) {
  const selectedMemberIds = preferences.memberUserIds;
  const filteredEntries = useMemo(
    () =>
      scopedEntries(entries, showWorkingHours, {
        isManager: isAdminOrManager,
        currentUserId,
        selectedMemberIds,
      }),
    [entries, selectedMemberIds, isAdminOrManager, currentUserId, showWorkingHours],
  );
  const filteredMembers = useMemo(
    () => scopedMembers(members, { isManager: isAdminOrManager, currentUserId, selectedMemberIds }),
    [members, selectedMemberIds, isAdminOrManager, currentUserId],
  );
  const filteredJobs = useMemo(
    () =>
      scopedJobs(calendarJobs, preferences.showJobs, {
        view,
        people,
        isManager: isAdminOrManager,
        currentUserId,
        selectedMemberIds,
      }),
    [calendarJobs, people, view, preferences.showJobs, selectedMemberIds, isAdminOrManager, currentUserId],
  );
  const filteredParkedJobs = useMemo(
    () => scopedParkedJobs(parkedJobs, { people, todayIso, isManager: isAdminOrManager, selectedMemberIds }),
    [parkedJobs, people, todayIso, selectedMemberIds, isAdminOrManager],
  );
  const memberNameMap = useMemo(
    () => Object.fromEntries(members.map((member) => [member.user_id, memberDisplayName(member)])),
    [members],
  );
  const filterMembers = useMemo(() => teamChoices(members, boardRows), [members, boardRows]);
  const boardTeams = useMemo(() => boardTeamsOf(boardRows), [boardRows]);
  const showActualTime = resolveShowActualTime(preferences);
  return {
    selectedMemberIds,
    filteredEntries,
    filteredMembers,
    filterMembers,
    people,
    filteredJobs,
    filteredParkedJobs,
    memberNameMap,
    boardTeams,
    showActualTime,
  };
}

export type CalendarViewScope = ReturnType<typeof useCalendarViewScope>;
