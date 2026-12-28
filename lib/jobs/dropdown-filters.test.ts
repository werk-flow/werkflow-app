import { describe, expect, test } from 'bun:test';
import { applyDropdownFilters } from './dropdown-filters';
import { type Job, type ProjectWithDetails } from './types';
import type { NextVisits } from './shown-date';
import { EMPTY_FILTER_STATE, sortUnifiedEntries, type UnifiedListEntry } from './unified-list';

function buildFilterTestJob(id: string, clientId: string | null, plannedDate: string | null): Job {
  return {
    id,
    organizationId: 'org',
    projectId: null,
    clientId,
    jobNumber: null,
    title: id,
    description: null,
    status: 'nicht_bearbeitet',
    executionState: null,
    executionVersion: 1,
    priority: 'mittel',
    plannedDate,
    plannedTime: null,
    estimatedDurationMinutes: null,
    plannedWorkingMinutes: null,
    actualCompletionDate: null,
    location: null,
    siteId: null,
    contactId: null,
    createdBy: 'user',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function buildFilterTestProject(
  id: string,
  clientId: string | null,
  plannedStartDate: string | null,
): ProjectWithDetails {
  return {
    id,
    organizationId: 'org',
    clientId,
    name: id,
    description: null,
    projectNumber: null,
    statusOverride: null,
    executionStateOverride: null,
    executionVersion: 1,
    executionOverrideReason: null,
    plannedStartDate,
    plannedEndDate: null,
    siteId: null,
    contactId: null,
    createdBy: 'user',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    client: null,
    jobCount: 1,
    completedJobCount: 0,
    inProgressJobCount: 0,
    parkedJobCount: 0,
  };
}

const standalone: UnifiedListEntry = {
  type: 'standalone-job',
  job: buildFilterTestJob('job-1', 'client-a', '2026-03-10'),
};
const project: UnifiedListEntry = {
  type: 'project',
  project: buildFilterTestProject('project-1', null, null),
  childJobs: [buildFilterTestJob('job-2', 'client-b', '2026-04-01')],
};
const entries = [standalone, project];

function filteredEntryIds(result: UnifiedListEntry[]): string[] {
  return result.map((entry) => (entry.type === 'standalone-job' ? entry.job.id : entry.project.id));
}

describe('applyDropdownFilters', () => {
  test('keeps everything without active filters', () => {
    expect(applyDropdownFilters(entries, EMPTY_FILTER_STATE, {})).toEqual(entries);
  });

  test('filters by entry type', () => {
    expect(
      filteredEntryIds(applyDropdownFilters(entries, { ...EMPTY_FILTER_STATE, entryType: 'jobs' }, {})),
    ).toEqual(['job-1']);
    expect(
      filteredEntryIds(applyDropdownFilters(entries, { ...EMPTY_FILTER_STATE, entryType: 'projekte' }, {})),
    ).toEqual(['project-1']);
  });

  test('matches a project client through its child jobs', () => {
    const filters = { ...EMPTY_FILTER_STATE, clientIds: ['client-b'] };
    expect(filteredEntryIds(applyDropdownFilters(entries, filters, {}))).toEqual(['project-1']);
  });

  test('matches employees through the assignment map', () => {
    const filters = { ...EMPTY_FILTER_STATE, employeeIds: ['user-1'] };
    expect(filteredEntryIds(applyDropdownFilters(entries, filters, { 'job-2': ['user-1'] }))).toEqual([
      'project-1',
    ]);
    expect(applyDropdownFilters(entries, filters, {})).toEqual([]);
  });

  test('lets entries without a planned date pass the date range', () => {
    const filters = { ...EMPTY_FILTER_STATE, dateFrom: '2026-03-15', dateTo: '2026-12-31' };
    expect(filteredEntryIds(applyDropdownFilters(entries, filters, {}))).toEqual(['project-1']);
  });

  test('„Ohne Termin“ keeps a project without a planned start, whatever its jobs plan', () => {
    expect(
      filteredEntryIds(applyDropdownFilters(entries, { ...EMPTY_FILTER_STATE, undated: true }, {})),
    ).toEqual(['project-1']);
  });
});

describe('a list whose rows show the next visit', () => {
  const day = (date: string, endDate = date) => ({ date, endDate, startAt: null, endAt: null });
  const jobs = (
    [
      ['returns', '2026-12-01'],
      ['planned', '2026-12-15'],
      ['on-site', '2026-12-07'],
      ['open', null],
    ] as const
  ).map(
    ([id, plannedDate]): UnifiedListEntry => ({
      type: 'standalone-job',
      job: buildFilterTestJob(id, null, plannedDate),
    }),
  );
  // „returns“ was visited on its planned day and comes again; „on-site“ runs over several days.
  const visits: NextVisits = { returns: day('2026-12-20'), 'on-site': day('2026-12-07', '2026-12-10') };

  test('stands in the order of the shown day, and by the planned date without visits', () => {
    const order = (direction: 'asc' | 'desc', shown?: NextVisits) =>
      filteredEntryIds(sortUnifiedEntries(jobs, 'datum', direction, {}, shown));
    expect(order('desc', visits)).toEqual(['returns', 'planned', 'on-site', 'open']);
    expect(order('asc', visits)).toEqual(['on-site', 'planned', 'returns', 'open']);
    expect(order('desc')).toEqual(['planned', 'on-site', 'returns', 'open']);
  });

  test('keeps a job for any day its row shows, and by the planned date without visits', () => {
    const kept = (dateFrom: string, dateTo: string, shown?: NextVisits) =>
      filteredEntryIds(applyDropdownFilters(jobs, { ...EMPTY_FILTER_STATE, dateFrom, dateTo }, {}, shown));
    expect(kept('2026-12-18', '', visits)).toEqual(['returns', 'open']);
    expect(kept('2026-12-09', '2026-12-09', visits)).toEqual(['on-site', 'open']);
    expect(kept('', '2026-12-06', visits)).toEqual(['open']);
    expect(kept('', '2026-12-06')).toEqual(['returns', 'open']);
  });

  test('keeps a project for any day its jobs show, and by its planned start without visits', () => {
    const projects: UnifiedListEntry[] = [
      {
        type: 'project',
        project: buildFilterTestProject('project', null, '2026-12-01'),
        childJobs: [
          buildFilterTestJob('returns', null, '2026-12-01'),
          buildFilterTestJob('on-site', null, null),
        ],
      },
    ];
    const kept = (day: string, shown?: NextVisits) =>
      filteredEntryIds(
        applyDropdownFilters(projects, { ...EMPTY_FILTER_STATE, dateFrom: day, dateTo: day }, {}, shown),
      );
    for (const shownDay of ['2026-12-01', '2026-12-09', '2026-12-20'])
      expect(kept(shownDay, visits)).toEqual(['project']);
    expect(kept('2026-12-15', visits)).toEqual([]);
    expect(kept('2026-12-09')).toEqual([]);
  });

  test('without visits keeps a project by its planned start alone, whatever its jobs plan', () => {
    const childJobs = [buildFilterTestJob('job', null, '2026-12-20')];
    const projects: UnifiedListEntry[] = [
      { type: 'project', project: buildFilterTestProject('planned', null, '2026-12-01'), childJobs },
      { type: 'project', project: buildFilterTestProject('open', null, null), childJobs },
    ];
    for (const day of ['2026-12-20', '2026-12-09'])
      expect(
        filteredEntryIds(
          applyDropdownFilters(projects, { ...EMPTY_FILTER_STATE, dateFrom: day, dateTo: day }, {}),
        ),
      ).toEqual(['open']);
  });
});
