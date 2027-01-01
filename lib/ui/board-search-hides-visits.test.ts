import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { usePlantafelModel } from '@/components/kalender/board/use-plantafel-model';
import type { CalendarJob } from '@/lib/jobs/types';
import type { DispatchRecipientDerivedState } from '@/lib/dispatch/types';
import { EMPTY_CALENDAR_BOARD, type CalendarBoardContext, type CalendarBoardRow } from '@/lib/calendar/board';
import { DEFAULT_CALENDAR_PREFERENCES, type CalendarPreferences } from '@/lib/calendar/preferences';

// Rule test: the Plantafel shows its search reset („Keine Termine gefunden“)
// exactly when a set search leaves no visit that the board's filters keep.
// Otherwise a search that only matched another team's visit read as free days
// with no way back, and „Termine“ switched off claimed the search found nothing
// (werk-flow/werkflow-planning#917, review findings S3 and S10).

const row = (employeeRecordId: string, teamId: string): CalendarBoardRow => ({
  employeeRecordId,
  userId: `user-${employeeRecordId}`,
  displayName: employeeRecordId,
  role: 'employee',
  hasLogin: true,
  teamId,
  teamName: `Team ${teamId}`,
  entryDate: null,
  exitDate: null,
  accessEndDate: null,
});

const visit = (occurrenceId: string, title: string, employeeRecordId: string): CalendarJob => ({
  id: occurrenceId,
  occurrenceId,
  jobId: `job-${occurrenceId}`,
  title,
  jobNumber: `AUF-${occurrenceId}`,
  status: 'nicht_bearbeitet',
  executionState: null,
  priority: 'mittel',
  plannedDate: '2026-10-05',
  plannedTime: '09:00',
  estimatedDurationMinutes: 60,
  plannedWorkingMinutes: null,
  location: 'Berlin',
  clientName: 'Müller GmbH',
  clientAddress: null,
  projectName: null,
  projectNumber: null,
  assignedUserIds: [],
  assignedEmployeeRecordIds: [employeeRecordId],
});

/** Anna in team 1 has an Installation; Ben in team 2 has the only Wartung. */
const JOBS = [visit('o-anna', 'Installation Bad', 'anna'), visit('o-ben', 'Wartung Heizung', 'ben')];

function board(dispatch: { employeeRecordId: string; state: DispatchRecipientDerivedState }[] = []) {
  const context: CalendarBoardContext = {
    ...EMPTY_CALENDAR_BOARD,
    rows: [row('anna', 't1'), row('ben', 't2')],
    dispatch: dispatch.map((entry) => ({ occurrenceId: `o-${entry.employeeRecordId}`, ...entry })),
  };
  return context;
}

function searchHidesVisits(input: {
  preferences: Partial<CalendarPreferences>;
  board?: CalendarBoardContext;
  jobs?: CalendarJob[];
  collapsedTeams?: ReadonlySet<string>;
}): boolean {
  function Probe() {
    const model = usePlantafelModel({
      anchorIso: '2026-10-05',
      todayIso: '2026-10-05',
      preferences: { ...DEFAULT_CALENDAR_PREFERENCES, ...input.preferences },
      showActualTime: false,
      board: input.board ?? board(),
      jobs: input.jobs ?? JOBS,
      entries: [],
      nowTick: 0,
      isManager: false,
      collapsedTeams: input.collapsedTeams ?? new Set(),
    });
    return createElement('output', null, String(model.searchHidesVisits));
  }
  const markup = renderToStaticMarkup(createElement(Probe));
  if (markup === '<output>true</output>') return true;
  if (markup === '<output>false</output>') return false;
  throw new Error(`unexpected probe markup: ${markup}`);
}

describe('the Plantafel offers its search reset only when no kept visit matches the search', () => {
  test('a search whose only match is in a filtered-out team offers the reset', () => {
    expect(searchHidesVisits({ preferences: { search: 'Wartung', teamIds: ['t1'] } })).toBe(true);
  });

  test('a search whose only match fails the dispatch filter offers the reset', () => {
    const dispatch = board([{ employeeRecordId: 'ben', state: 'ausstehend' }]);
    expect(
      searchHidesVisits({
        preferences: { search: 'Wartung', dispatchStates: ['bestaetigt'] },
        board: dispatch,
      }),
    ).toBe(true);
  });

  test('a match on a collapsed team still counts as found', () => {
    expect(searchHidesVisits({ preferences: { search: 'Wartung' }, collapsedTeams: new Set(['t2']) })).toBe(
      false,
    );
  });

  test('with „Termine“ off the search hides nothing, so there is no reset', () => {
    expect(searchHidesVisits({ preferences: { search: 'Zzz kein Treffer', showJobs: false } })).toBe(false);
  });

  test('an empty search never offers the reset', () => {
    const otherTeamOnly = JOBS.slice(1);
    expect(searchHidesVisits({ preferences: { search: '', teamIds: ['t1'] }, jobs: otherTeamOnly })).toBe(
      false,
    );
    expect(searchHidesVisits({ preferences: { search: '   ' } })).toBe(false);
  });

  test('a team with no visits offers no reset for a blank search', () => {
    expect(searchHidesVisits({ preferences: { search: '   ', teamIds: ['t1'] }, jobs: [] })).toBe(false);
  });
});
