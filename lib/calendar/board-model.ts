import {
  ABSENCE_LABELS,
  boardDayKey,
  isNoteEntry,
  type CalendarBoardDay,
  type CalendarBoardRow,
  type CalendarBoardRowlessAssignee,
  type CalendarDispatchState,
} from './board';
import { minutesOfDay, type BoardSpanItem } from './board-layout';
import type { CalendarJob } from '@/lib/jobs/types';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { unavailabilityOn, type Unavailability } from '@/lib/planning/availability';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';

/**
 * Pure model of the Plantafel (P1-24a): which rows exist, which cards each
 * row shows, and the bars and time totals beside them. Everything a test
 * can prove without a browser lives here; the components only render.
 */

const UNASSIGNED_ROW_KEY = 'unassigned';
const NO_TEAM_KEY = 'no-team';

export type BoardRowModel =
  | { key: string; kind: 'person'; row: CalendarBoardRow }
  | { key: typeof UNASSIGNED_ROW_KEY; kind: 'unassigned'; row: null };

export type BoardTeamGroup = { key: string; name: string; rows: BoardRowModel[] };

// A filter key is never an assignment. Keep saved user ids and distinguish records without one.
export function boardMemberId(employeeRecordId: string, userId: string | null): string {
  return userId ?? `record:${employeeRecordId}`;
}

export function groupBoardRows(input: {
  rows: readonly CalendarBoardRow[];
  includeUnassigned: boolean;
  memberUserIds: readonly string[] | null;
  teamIds: readonly string[];
}): BoardTeamGroup[] {
  const groups = new Map<string, BoardTeamGroup>();
  if (input.includeUnassigned) {
    groups.set(UNASSIGNED_ROW_KEY, {
      key: UNASSIGNED_ROW_KEY,
      name: 'Ohne Zuweisung',
      rows: [{ key: UNASSIGNED_ROW_KEY, kind: 'unassigned', row: null }],
    });
  }
  const visibleRows = input.rows.filter((row) => {
    if (input.memberUserIds && !input.memberUserIds.includes(boardMemberId(row.employeeRecordId, row.userId)))
      return false;
    if (input.teamIds.length > 0 && !(row.teamId && input.teamIds.includes(row.teamId))) return false;
    return true;
  });
  const teamOrder = [
    ...new Map(
      visibleRows.filter((row) => row.teamId).map((row) => [row.teamId ?? '', row.teamName ?? '']),
    ).entries(),
  ].sort((left, right) => left[1].localeCompare(right[1], 'de'));
  for (const [teamId, teamName] of teamOrder) groups.set(teamId, { key: teamId, name: teamName, rows: [] });
  groups.set(NO_TEAM_KEY, { key: NO_TEAM_KEY, name: 'Ohne Team', rows: [] });
  for (const row of [...visibleRows].sort((left, right) =>
    left.displayName.localeCompare(right.displayName, 'de'),
  )) {
    const group = groups.get(row.teamId ?? NO_TEAM_KEY);
    group?.rows.push({ key: row.employeeRecordId, kind: 'person', row });
  }
  return [...groups.values()].filter((group) => group.rows.length > 0);
}

/** Every person the board knows by record: its rows and the visits' assignees without one. */
export type BoardPeople = ReadonlyMap<string, CalendarBoardRowlessAssignee>;

export function indexBoardPeople(
  rows: readonly CalendarBoardRow[],
  rowlessAssignees: readonly CalendarBoardRowlessAssignee[],
): Map<string, CalendarBoardRowlessAssignee> {
  return new Map([...rows, ...rowlessAssignees].map((person) => [person.employeeRecordId, person] as const));
}

/** An assignee who cannot work the visit: outside their employment or app access on one of its days. */
export type UnavailableAssignee = { employeeRecordId: string; name: string; reason: Unavailability };

const UNAVAILABILITY_LABELS: Record<Unavailability, string> = {
  after_exit: 'Ausgeschieden',
  before_entry: 'Noch nicht eingetreten',
  access_ended: 'Zugang beendet',
};

/** Why the assignee cannot work the visit, in one word or two: „Ausgeschieden“. */
export function unavailabilityLabel(reason: Unavailability): string {
  return UNAVAILABILITY_LABELS[reason];
}

/** The visit's people by record; a legacy job names them by user id. */
function assigneeRecordIds(job: CalendarJob, people: BoardPeople): string[] {
  if (job.assignedEmployeeRecordIds) return job.assignedEmployeeRecordIds;
  const recordIdByUserId = new Map(
    [...people.values()].flatMap((person) =>
      person.userId ? [[person.userId, person.employeeRecordId] as const] : [],
    ),
  );
  return job.assignedUserIds.flatMap((userId) => recordIdByUserId.get(userId) ?? []);
}

/**
 * The scheduled visit's assignees who are outside their employment or app
 * access on its first or last day (both change only once, so the two ends
 * decide the whole span). A skipped or cancelled visit is history and names
 * none, and so does a person the board does not know.
 */
export function unavailableAssignees(job: CalendarJob, people: BoardPeople): UnavailableAssignee[] {
  if (job.occurrenceStatus === 'skipped' || job.occurrenceStatus === 'cancelled') return [];
  const span = occurrenceSpan(job);
  if (!span) return [];
  const lastDate = addLocalDays(span.endDateExclusive, -1);
  return assigneeRecordIds(job, people).flatMap((employeeRecordId) => {
    const person = people.get(employeeRecordId);
    const reason = person
      ? (unavailabilityOn(person, span.startDate) ?? unavailabilityOn(person, lastDate))
      : null;
    return person && reason ? [{ employeeRecordId, name: person.displayName, reason }] : [];
  });
}

/**
 * Cards belong to the rows of their assignees; legacy jobs know only user ids.
 * „Ohne Zuweisung“ holds a visit nobody can work: without people, or with
 * only people outside their employment or app access on its days. A shared
 * visit stays with the people who remain.
 */
export function rowOwnsJob(model: BoardRowModel, job: CalendarJob, people: BoardPeople): boolean {
  const recordIds = job.assignedEmployeeRecordIds ?? [];
  const userIds = job.assignedUserIds;
  if (model.kind === 'unassigned') {
    const assigneeCount = recordIds.length > 0 ? recordIds.length : userIds.length;
    return assigneeCount === 0 || unavailableAssignees(job, people).length >= assigneeCount;
  }
  if (recordIds.length > 0) return recordIds.includes(model.row.employeeRecordId);
  return model.row.userId !== null && userIds.includes(model.row.userId);
}

export function matchesBoardSearch(job: CalendarJob, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase('de');
  if (!needle) return true;
  return [job.title, job.clientName, job.jobNumber, job.location, job.projectName].some((value) =>
    value?.toLocaleLowerCase('de').includes(needle),
  );
}

export function occurrenceSpan(job: CalendarJob): BoardSpanItem | null {
  if (!job.plannedDate) return null;
  const startDate = job.startAt ? formatBerlinLocalDate(job.startAt) : job.plannedDate;
  const endDateExclusive =
    job.endDateExclusive ??
    (job.endAt
      ? addLocalDays(formatBerlinLocalDate(new Date(new Date(job.endAt).getTime() - 1)), 1)
      : addLocalDays(startDate, 1));
  return {
    key: job.id,
    startDate,
    endDateExclusive: endDateExclusive > startDate ? endDateExclusive : addLocalDays(startDate, 1),
    sortMinutes: job.plannedTime ? minutesOfDay(job.plannedTime) : -1,
  };
}

/**
 * The person-days (`boardDayKey`) that scheduled work covers, from every
 * visit of the window, so a filter that hides a card never hides the work. A
 * note and a skipped or cancelled visit carry none; an all-day visit counts on
 * every day it spans, even where its planned minutes are zero. A legacy job
 * names its people by user id, which `recordIdByUserId` resolves.
 */
export function plannedWorkDays(
  jobs: readonly CalendarJob[],
  recordIdByUserId: ReadonlyMap<string, string>,
): Set<string> {
  const keys = new Set<string>();
  for (const job of jobs) {
    if (job.occurrenceStatus === 'skipped' || job.occurrenceStatus === 'cancelled' || isNoteEntry(job))
      continue;
    const span = occurrenceSpan(job);
    if (!span) continue;
    const records =
      job.assignedEmployeeRecordIds ??
      job.assignedUserIds.flatMap((userId) => recordIdByUserId.get(userId) ?? []);
    for (let date = span.startDate; date < span.endDateExclusive; date = addLocalDays(date, 1)) {
      for (const record of records) keys.add(boardDayKey(record, date));
    }
  }
  return keys;
}

export type BoardAbsenceItem = BoardSpanItem & {
  kind: 'vacation' | 'sickness' | 'school';
  pending: boolean;
  label: string;
};

/** A run of one person's consecutive Berufsschule days. */
export type SchoolCalendarEntry = {
  employeeRecordId: string;
  personName: string;
  startDate: string;
  endDate: string;
};

/**
 * The window's Berufsschule days as runs per person, from the board's
 * capacity days (the planning owner's target resolution): a day whose
 * absence is a school day. A day covered by a vacation or a sickness shows
 * that absence instead, as the target attributes it.
 */
export function schoolCalendarEntries(board: {
  rows: readonly Pick<CalendarBoardRow, 'employeeRecordId' | 'displayName'>[];
  days: readonly CalendarBoardDay[];
}): SchoolCalendarEntry[] {
  const nameByRecord = new Map(board.rows.map((row) => [row.employeeRecordId, row.displayName]));
  const schoolDays = board.days
    .filter((day) => day.absence?.type === 'school')
    .toSorted(
      (left, right) =>
        left.employeeRecordId.localeCompare(right.employeeRecordId) || left.date.localeCompare(right.date),
    );
  const entries: SchoolCalendarEntry[] = [];
  for (const day of schoolDays) {
    const last = entries.at(-1);
    if (last?.employeeRecordId === day.employeeRecordId && addLocalDays(last.endDate, 1) === day.date) {
      last.endDate = day.date;
      continue;
    }
    entries.push({
      employeeRecordId: day.employeeRecordId,
      personName: nameByRecord.get(day.employeeRecordId) ?? 'Unbekannt',
      startDate: day.date,
      endDate: day.date,
    });
  }
  return entries;
}

export function absenceItems(input: {
  vacation: readonly VacationCalendarEntry[];
  sickness: readonly SicknessCalendarEntry[];
  school: readonly SchoolCalendarEntry[];
  /** One person's absences on the board; null lists everyone's (the month). */
  employeeRecordId: string | null;
  omitPersonName?: boolean;
}): BoardAbsenceItem[] {
  const person = (name: string) => (input.omitPersonName ? '' : ` – ${name}`);
  const items: BoardAbsenceItem[] = [];
  for (const entry of input.vacation) {
    if (input.employeeRecordId !== null && entry.employeeRecordId !== input.employeeRecordId) continue;
    const half = entry.dayPortion === 'half_day' ? ' (halber Tag)' : '';
    items.push({
      key: `vacation:${entry.id}`,
      startDate: entry.startDate,
      endDateExclusive: addLocalDays(entry.endDate, 1),
      sortMinutes: -2,
      kind: 'vacation',
      pending: entry.status === 'pending',
      label: `Urlaub${person(entry.personName)}${half}${entry.status === 'pending' ? ' (angefragt)' : ''}`,
    });
  }
  for (const entry of input.sickness) {
    if (input.employeeRecordId !== null && entry.employeeRecordId !== input.employeeRecordId) continue;
    const half = entry.dayPortion === 'half_day' ? ' (halber Tag)' : '';
    items.push({
      key: `sickness:${entry.id}`,
      startDate: entry.startDate,
      endDateExclusive: addLocalDays(entry.endDate, 1),
      sortMinutes: -2,
      kind: 'sickness',
      pending: false,
      label: `Abwesend${person(entry.personName)}${half}${entry.openEnded ? ' (bis auf Weiteres)' : ''}`,
    });
  }
  for (const entry of input.school) {
    if (input.employeeRecordId !== null && entry.employeeRecordId !== input.employeeRecordId) continue;
    items.push({
      key: `school:${entry.employeeRecordId}:${entry.startDate}`,
      startDate: entry.startDate,
      endDateExclusive: addLocalDays(entry.endDate, 1),
      sortMinutes: -2,
      kind: 'school',
      pending: false,
      label: `${ABSENCE_LABELS.school}${person(entry.personName)}`,
    });
  }
  return items;
}

/** Recorded time per person and Berlin date, with the provisional flag, for the actual-time strip. */
export function actualMinutesByUserDate(
  entries: readonly TimeEntry[],
  now = new Date(),
): Map<string, { minutes: number; pending: boolean }> {
  const byUser = new Map<string, TimeEntry[]>();
  for (const entry of entries) {
    const list = byUser.get(entry.userId) ?? [];
    list.push(entry);
    byUser.set(entry.userId, list);
  }
  const totals = new Map<string, { minutes: number; pending: boolean }>();
  for (const [userId, userEntries] of byUser) {
    for (const block of calculateCalendarWorkBlocks(userEntries)) {
      const start = new Date(block.start);
      const end = block.end ? new Date(block.end) : now;
      const date = formatBerlinLocalDate(start);
      const key = `${userId}:${date}`;
      const current = totals.get(key) ?? { minutes: 0, pending: false };
      current.minutes += Math.max(0, (end.getTime() - start.getTime()) / 60_000);
      current.pending = current.pending || block.isPending;
      totals.set(key, current);
    }
  }
  return totals;
}

export function dispatchStateMatches(state: CalendarDispatchState, filters: readonly string[]): boolean {
  return filters.length === 0 || filters.includes(state);
}

export type BoardReassignmentTarget = {
  employeeRecordId: string | null;
  userId: string | null;
  date: string;
};

/**
 * The one place that turns "this card, from that row, onto this cell" into
 * the fields to write: the drop and the popover's „Verschieben" form share
 * it. Returns null when nothing changes. A card taken from the unassigned
 * row gains the person and lets go of the people who cannot work it, so a
 * leaver's visit moves to its new person; one dropped there loses the source
 * person; between rows the source person is replaced, so a two-person visit
 * keeps the other.
 */
export function reassignmentChanges(input: {
  job: CalendarJob;
  sourceEmployeeRecordId: string | null;
  sourceUserId: string | null;
  target: BoardReassignmentTarget;
  people: BoardPeople;
}): { plannedDate?: string; assignedUserIds?: string[]; assignedEmployeeRecordIds?: string[] } | null {
  const { job, sourceEmployeeRecordId, sourceUserId, target } = input;
  const dateChanged = job.plannedDate !== target.date;
  const rowChanged = target.employeeRecordId !== sourceEmployeeRecordId;
  if (!dateChanged && !rowChanged) return null;
  const swap = <Id extends string>(ids: readonly Id[], source: Id | null, next: Id | null): Id[] => {
    if (next === null) return ids.filter((id) => id !== source);
    if (source === null) return ids.includes(next) ? [...ids] : [...ids, next];
    return ids.map((id) => (id === source ? next : id));
  };
  const released =
    sourceEmployeeRecordId === null && target.employeeRecordId !== null
      ? unavailableAssignees(job, input.people).map((assignee) => assignee.employeeRecordId)
      : [];
  const releasedUserIds = released.flatMap((recordId) => input.people.get(recordId)?.userId ?? []);
  const recordIds = (job.assignedEmployeeRecordIds ?? []).filter((id) => !released.includes(id));
  const userIds = job.assignedUserIds.filter((id) => !releasedUserIds.includes(id));
  return {
    ...(dateChanged ? { plannedDate: target.date } : {}),
    ...(rowChanged
      ? {
          assignedUserIds: swap(userIds, sourceUserId, target.userId),
          ...(job.occurrenceId
            ? { assignedEmployeeRecordIds: swap(recordIds, sourceEmployeeRecordId, target.employeeRecordId) }
            : {}),
        }
      : {}),
  };
}
