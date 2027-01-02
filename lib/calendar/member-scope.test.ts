import { describe, expect, test } from 'bun:test';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import { indexBoardPeople } from './board-model';
import type { CalendarJob } from '@/lib/jobs/types';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  boardTeamsOf,
  scopedBoard,
  toggleMember,
  scopedEntries,
  scopedJobs,
  scopedMembers,
  scopedParkedJobs,
  type MemberScope,
} from './member-scope';

function entry(id: string, userId: string): TimeEntry {
  return {
    id,
    userId,
    organizationId: 'org-1',
    entryType: 'clock_in',
    timestamp: '2026-10-05T07:00:00Z',
    isManual: false,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2026-10-05T07:00:00Z',
    updatedAt: '2026-10-05T07:00:00Z',
  };
}

function job(id: string, assignedUserIds: string[]): CalendarJob {
  return {
    id,
    title: id,
    jobNumber: null,
    status: 'nicht_bearbeitet',
    executionState: null,
    priority: 'mittel',
    plannedDate: '2026-10-05',
    plannedTime: null,
    estimatedDurationMinutes: null,
    plannedWorkingMinutes: null,
    location: null,
    clientName: null,
    clientAddress: null,
    projectName: null,
    projectNumber: null,
    assignedUserIds,
  };
}

function row(employeeRecordId: string, team: { id: string; name: string } | null): CalendarBoardRow {
  return {
    employeeRecordId,
    userId: null,
    displayName: employeeRecordId,
    role: null,
    hasLogin: false,
    teamId: team?.id ?? null,
    teamName: team?.name ?? null,
    entryDate: null,
    exitDate: null,
    accessEndDate: null,
  };
}

const people = indexBoardPeople(
  [{ ...row('r1', null), userId: 'me', hasLogin: true }, row('r2', null), row('r3', null)],
  [{ ...row('past', null), exitDate: '2026-09-01' }],
);
const manager: MemberScope & { people: typeof people; todayIso: string } = {
  todayIso: '2026-10-05',
  people,
  isManager: true,
  currentUserId: 'me',
  selectedMemberIds: null,
};
const employee = { ...manager, isManager: false, currentUserId: 'me', selectedMemberIds: ['other'] };

describe('member scope', () => {
  test('recorded time needs working hours and follows the selection or the own user', () => {
    const own = entry('1', 'me');
    const foreign = entry('2', 'other');
    const entries = [own, foreign];
    expect(scopedEntries(entries, false, manager)).toEqual([]);
    expect(scopedEntries(entries, true, manager)).toBe(entries);
    expect(scopedEntries(entries, true, { ...manager, selectedMemberIds: ['other'] })).toEqual([foreign]);
    expect(scopedEntries(entries, true, employee)).toEqual([own]);
  });

  test('members follow the selection for managers and are only the own user otherwise', () => {
    const members = [{ user_id: 'me' }, { user_id: 'other' }];
    expect(scopedMembers(members, manager)).toBe(members);
    expect(scopedMembers(members, { ...manager, selectedMemberIds: ['other'] })).toEqual([
      { user_id: 'other' },
    ]);
    expect(scopedMembers(members, employee)).toEqual([{ user_id: 'me' }]);
  });

  test('a selection keeps unassigned jobs; an employee sees only own jobs and no Parkplatz', () => {
    const jobs = [job('own', ['me']), job('open', []), job('foreign', ['third'])];
    const selection = { ...manager, selectedMemberIds: ['me'] };
    expect(scopedJobs(jobs, false, { ...manager, view: 'day' })).toEqual([]);
    expect(scopedJobs(jobs, true, { ...selection, view: 'week' }).map((item) => item.id)).toEqual([
      'own',
      'open',
    ]);
    expect(scopedJobs(jobs, true, { ...employee, view: 'week' }).map((item) => item.id)).toEqual(['own']);
    expect(scopedParkedJobs(jobs, selection).map((item) => item.id)).toEqual(['own', 'open']);
    expect(scopedParkedJobs(jobs, manager)).toBe(jobs);
    expect(scopedParkedJobs(jobs, employee)).toEqual([]);
  });

  test.each(['day', 'week', 'month'] as const)(
    'the %s keeps a shared visit for either person and hides other assigned work',
    (view) => {
      const shared = { ...job('shared', ['me']), assignedEmployeeRecordIds: ['r1', 'r2'] };
      const separate = { ...job('other', []), assignedEmployeeRecordIds: ['r3'] };
      const open = job('open', []);
      for (const id of ['record:r2', 'me']) {
        const selection = { ...manager, selectedMemberIds: [id] };
        expect(scopedJobs([shared, separate, open], true, { ...selection, view })).toEqual([shared, open]);
      }
    },
  );

  test('hiding visits keeps the week’s capacity inputs within the member selection', () => {
    const own = job('own', ['me']);
    const jobs = [own, job('foreign', ['third'])];
    expect(scopedJobs(jobs, false, { ...manager, selectedMemberIds: ['me'], view: 'week' })).toEqual([own]);
    expect(scopedJobs(jobs, false, { ...employee, view: 'week' })).toEqual([own]);
    expect(scopedJobs(jobs, false, { ...manager, view: 'month' })).toEqual([]);
  });

  test('the board retains a visit only assigned to a leaver', () => {
    const jobs = [{ ...job('past', []), assignedEmployeeRecordIds: ['past'] }];
    const selection = { ...manager, selectedMemberIds: [] };
    expect(scopedJobs(jobs, true, { ...selection, view: 'week' })).toEqual(jobs);
  });

  test('an undated parked job stays visible when its only login has lost access today', () => {
    const ended = { ...row('past', null), userId: 'former', accessEndDate: manager.todayIso };
    const selection = { ...manager, people: indexBoardPeople([], [ended]), selectedMemberIds: [] };
    const parked = { ...job('parked', ['former']), plannedDate: null };
    const shared = { ...parked, assignedUserIds: ['former', 'other'] };
    expect(scopedParkedJobs([parked, shared], selection)).toEqual([parked]);
    expect(scopedParkedJobs([parked], { ...selection, todayIso: '2026-10-04' })).toEqual([]);
  });

  test('changing a checkbox keeps selections outside the loaded dates, even with all visible checked', () => {
    expect(toggleMember(['record:past', 'me'], ['me', 'record:r2'], 'me')).toEqual(['record:past']);
    expect(toggleMember(['record:past', 'me'], ['me', 'record:r2'], 'record:r2')).toEqual([
      'record:past',
      'me',
      'record:r2',
    ]);
    expect(toggleMember(null, ['me', 'record:r2'], 'me')).toEqual(['record:r2']);
    expect(toggleMember(['me'], ['me', 'record:r2'], 'record:r2')).toBeNull();
  });

  test('the day rows and all three month absence bars follow the same record selection', () => {
    const rows = [row('r2', null), row('r3', null)];
    const entries = rows.map(
      ({ employeeRecordId }) =>
        ({
          employeeRecordId,
          id: employeeRecordId,
          personName: employeeRecordId,
          startDate: '2026-10-05',
          endDate: '2026-10-05',
          dayPortion: 'full',
          status: 'approved',
          openEnded: false,
        }) as const,
    );
    const data = { rows, vacation: entries, sickness: entries, school: entries };
    expect(scopedBoard(data, null)).toBe(data);
    expect(scopedBoard(data, ['record:r2'])).toEqual({
      rows: rows.slice(0, 1),
      vacation: entries.slice(0, 1),
      sickness: entries.slice(0, 1),
      school: entries.slice(0, 1),
    });
  });

  test('board teams appear once each in German order', () => {
    const rows = [
      row('r1', { id: 't2', name: 'Öl' }),
      row('r2', { id: 't1', name: 'Bad' }),
      row('r3', { id: 't2', name: 'Öl' }),
      row('r4', null),
    ];
    expect(boardTeamsOf(rows)).toEqual([
      { id: 't1', name: 'Bad' },
      { id: 't2', name: 'Öl' },
    ]);
  });
});
