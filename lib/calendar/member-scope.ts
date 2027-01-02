import type { CalendarBoardRow } from '@/lib/calendar/board';
import { boardMemberId, rowOwnsJob, type BoardPeople, type SchoolCalendarEntry } from './board-model';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';
import type { CalendarJob } from '@/lib/jobs/types';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import type { TimeEntry } from '@/lib/time-tracking/types';

/**
 * The calendar's member scope. A manager sees the selected members (null
 * means everyone); everybody else sees only their own records.
 */
export type MemberScope = {
  isManager: boolean;
  currentUserId: string;
  selectedMemberIds: readonly string[] | null;
};

// A person can be outside the loaded employment window. Only the explicit
// „Alle“ and „Keine“ buttons reset a selection containing such people.
export function toggleMember(selected: string[] | null, visible: string[], id: string): string[] | null {
  const current = selected ?? visible;
  if (current.includes(id)) return current.filter((value) => value !== id);
  const next = [...current, id];
  return next.length === visible.length && visible.every((value) => next.includes(value)) ? null : next;
}

type BoardSelection = {
  rows: CalendarBoardRow[];
  vacation: VacationCalendarEntry[];
  sickness: SicknessCalendarEntry[];
  school: SchoolCalendarEntry[];
};

/** The day rows and the month’s absence bars use the same personnel records. */
export function scopedBoard(data: BoardSelection, selected: readonly string[] | null): BoardSelection {
  if (!selected) return data;
  const rows = data.rows.filter((row) => selected.includes(boardMemberId(row.employeeRecordId, row.userId)));
  const records = new Set(rows.map((row) => row.employeeRecordId));
  const visible = (entry: { employeeRecordId: string }) => records.has(entry.employeeRecordId);
  return {
    rows,
    vacation: data.vacation.filter(visible),
    sickness: data.sickness.filter(visible),
    school: data.school.filter(visible),
  };
}

/** Recorded time is drawn only while working hours are switched on. */
export function scopedEntries(
  entries: TimeEntry[],
  showWorkingHours: boolean,
  scope: MemberScope,
): TimeEntry[] {
  if (!showWorkingHours) return [];
  if (!scope.isManager) return entries.filter((entry) => entry.userId === scope.currentUserId);
  const selected = scope.selectedMemberIds;
  return selected ? entries.filter((entry) => selected.includes(entry.userId)) : entries;
}

export function scopedMembers<Member extends { user_id: string }>(
  members: Member[],
  scope: MemberScope,
): Member[] {
  if (!scope.isManager) return members.filter((member) => member.user_id === scope.currentUserId);
  const selected = scope.selectedMemberIds;
  return selected ? members.filter((member) => selected.includes(member.user_id)) : members;
}

/** Planned work; unassigned visits stay visible under every member selection. */
export function scopedJobs(
  jobs: CalendarJob[],
  showJobs: boolean,
  scope: MemberScope & { view: CalendarNavigationView; people: BoardPeople },
): CalendarJob[] {
  // The week hides cards after computing planned hours for the same people.
  if (!showJobs && scope.view !== 'week') return [];
  if (!scope.isManager) return jobs.filter((job) => job.assignedUserIds.includes(scope.currentUserId));
  return selectedOrUnassigned(jobs, scope.selectedMemberIds, scope.people);
}

/** The Parkplatz belongs to managers; unassigned parked jobs stay visible under every selection. */
export function scopedParkedJobs(
  parkedJobs: CalendarJob[],
  scope: Pick<MemberScope, 'isManager' | 'selectedMemberIds'> & { people: BoardPeople; todayIso: string },
): CalendarJob[] {
  if (!scope.isManager) return [];
  return selectedOrUnassigned(parkedJobs, scope.selectedMemberIds, scope.people, scope.todayIso);
}

function selectedOrUnassigned(
  jobs: CalendarJob[],
  selected: readonly string[] | null,
  people: BoardPeople,
  parkedToday?: string,
): CalendarJob[] {
  if (!selected) return jobs;
  const ids = new Set(selected);
  return jobs.filter((job) => {
    if (job.assignedUserIds.some((id) => ids.has(id))) return true;
    const records = job.assignedEmployeeRecordIds;
    if (records?.some((id) => ids.has(boardMemberId(id, people.get(id)?.userId ?? null)))) return true;
    // An undated parked job uses today's availability regardless of the week on screen.
    const dated = parkedToday && !job.plannedDate ? { ...job, plannedDate: parkedToday } : job;
    return rowOwnsJob({ key: 'unassigned', kind: 'unassigned', row: null }, dated, people);
  });
}

/** The teams on the board, once each, in German name order. */
export function boardTeamsOf(rows: readonly CalendarBoardRow[]): Array<{ id: string; name: string }> {
  const teams = new Map<string, string>();
  for (const row of rows) if (row.teamId && row.teamName) teams.set(row.teamId, row.teamName);
  return [...teams].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
