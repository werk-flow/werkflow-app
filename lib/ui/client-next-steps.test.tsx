import { expect, test } from 'bun:test';
import { useContext, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { jobDate, NextVisitsContext } from '@/components/auftraege/list/job-date';
import { auftraegeColumns } from '@/components/auftraege/list/unified-auftraege-columns';
import { UnifiedAuftraegeMobileCards } from '@/components/auftraege/list/unified-auftraege-mobile-cards';
import { UnifiedAuftraegeJobRowCells } from '@/components/auftraege/list/unified-auftraege-row-cells';
import { WorkRows } from '@/components/auftraege/list/work-rows';
import { ClientRequestsSection } from '@/components/kunden/client-requests-section';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';

const text = (markup: string) =>
  markup
    // What only a phone draws, beside the same words for a screen reader.
    .replace(/<span aria-hidden="true" class="sm:hidden">.*?<\/span>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const plannedJob: Job = {
  id: 'job',
  organizationId: 'organization-1',
  projectId: null,
  clientId: 'client-1',
  jobNumber: 'AUF-1',
  title: 'Heizung warten',
  description: null,
  status: 'nicht_bearbeitet',
  executionState: null,
  executionVersion: 1,
  priority: 'mittel',
  plannedDate: '2026-11-02',
  plannedTime: null,
  estimatedDurationMinutes: null,
  plannedWorkingMinutes: null,
  actualCompletionDate: null,
  location: null,
  siteId: null,
  contactId: null,
  createdBy: 'user-1',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
};

/** The date cell of the table's row and the phone's row, as a list renders them. */
function shownDates(visits: NextVisits | undefined, job = plannedJob): string[] {
  const row = (
    <UnifiedAuftraegeJobRowCells
      job={job}
      memberLookup={new Map()}
      assignedUserIds={[]}
      detailHref="/auftraege/job"
      clientName=""
      isActive={false}
      isSettling={false}
      visibleColumns={['datum']}
      columns={auftraegeColumns(['datum'], false).filter(({ id }) => id === 'datum')}
      members={[]}
    />
  );
  const phone = (
    <UnifiedAuftraegeMobileCards
      entries={[{ type: 'standalone-job', job }]}
      pagedChildren={false}
      projectAssignmentMap={{}}
      clientMap={{}}
      isAdminOrManager={false}
      activeJobIds={new Set()}
      rowFeedback={{ pendingIds: new Set(), settlingIds: new Set() }}
      memberLookup={new Map()}
      jobAssignmentMap={{}}
      jobMenuProps={{ members: [] }}
      projectMenuProps={{ jobs: [] }}
    />
  );
  return [row, phone].map((list) =>
    text(renderToStaticMarkup(visits ? <NextVisitsContext value={visits}>{list}</NextVisitsContext> : list)),
  );
}

test('both rows show the next visit, and without visits the planned date with its time', () => {
  const visit = { date: '2026-12-10', endDate: '2026-12-10', startAt: null, endAt: null };
  const timed = { ...plannedJob, plannedTime: '09:15' };
  for (const shown of shownDates({ job: visit }, timed)) {
    expect(shown).toContain('Nächster Einsatz Do., 10.12.');
    expect(shown).not.toContain('02.11.2026');
  }
  for (const shown of [...shownDates({}, timed), ...shownDates(undefined, timed)]) {
    expect(shown).toContain('02.11.2026, 09:15');
    expect(shown).not.toContain('Nächster Einsatz');
  }
});

test('a parked job shows its reason before the date, and alone without one', () => {
  const parked: Job = { ...plannedJob, status: 'geparkt', parkingReason: 'Kunde' };
  for (const shown of shownDates({}, parked)) expect(shown).toMatch(/Kunde\s*·\s*02\.11\.2026/);
  const [row, phone] = shownDates({}, { ...parked, plannedDate: null });
  expect(row).toBe('Kunde');
  expect(phone).toMatch(/· Kunde · Altbestand · Mittel$/);
  expect(shownDates({}, { ...plannedJob, plannedDate: null })[0]).toBe('—');
});

test('a job names its next visit, else its planned date', () => {
  const visits: Record<string, NextJobVisit> = {
    timed: {
      date: '2026-12-10',
      endDate: '2026-12-10',
      startAt: '2026-12-10T06:30:00.000Z',
      endAt: '2026-12-10T14:15:00.000Z',
    },
    'all-day': { date: '2026-12-10', endDate: '2026-12-10', startAt: null, endAt: null },
    'timed-span': {
      date: '2026-12-07',
      endDate: '2026-12-10',
      startAt: '2026-12-07T07:00:00.000Z',
      endAt: '2026-12-10T15:00:00.000Z',
    },
    'all-day-span': { date: '2026-12-07', endDate: '2026-12-10', startAt: null, endAt: null },
  };
  const date = (id: string, plannedDate: string | null = '2026-11-02') =>
    text(renderToStaticMarkup(<>{jobDate({ job: { plannedDate }, visit: visits[id], empty: '—' })}</>));
  expect(date('timed')).toBe('Nächster Einsatz Do., 10.12. 07:30–15:15');
  expect(date('all-day')).toBe('Nächster Einsatz Do., 10.12.');
  expect(date('timed-span')).toBe('Nächster Einsatz 07.12., 08:00 – 10.12., 16:00');
  expect(date('all-day-span')).toBe('Nächster Einsatz Mo., 07.12. – Do., 10.12.');
  expect(date('none')).toBe('02.11.2026');
  expect(date('none', null)).toBe('—');
});

const VISIT = {
  date: '2026-12-10',
  endDate: '2026-12-10',
  startAt: '2026-12-10T06:30:00.000Z',
  endAt: '2026-12-10T14:15:00.000Z',
};
const unplanned: Job = { ...plannedJob, plannedDate: null, executionState: 'not_started' };
const project: ProjectWithDetails = {
  id: 'project-1',
  organizationId: 'organization-1',
  clientId: 'client-1',
  siteId: null,
  contactId: null,
  description: null,
  executionVersion: 1,
  createdBy: 'user-1',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  name: 'Strangsanierung',
  projectNumber: 'PRJ-1',
  statusOverride: null,
  executionStateOverride: null,
  executionOverrideReason: null,
  plannedStartDate: null,
  plannedEndDate: null,
  client: null,
  jobCount: 5,
  completedJobCount: 3,
  inProgressJobCount: 0,
  parkedJobCount: 0,
};

/** The rows of a customer's or a person's page as text. */
function workRows(
  entry: ComponentProps<typeof WorkRows>['entries'][number],
  { visits, ...options }: Partial<ComponentProps<typeof WorkRows>> & { visits?: NextVisits | undefined } = {},
) {
  return text(
    renderToStaticMarkup(
      <NextVisitsContext value={visits}>
        <WorkRows
          entries={[entry]}
          clientMap={{ 'client-1': 'WEG Lindenhof' }}
          jobAssignmentMap={{}}
          members={['Weber', 'Brandt', 'Kirsch'].map((lastName, index) => ({
            userId: `user-${index + 1}`,
            firstName: 'Jo',
            lastName,
            role: 'employee',
          }))}
          isAdminOrManager={false}
          isArchive={false}
          hideClientColumn
          visibleColumns={DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS}
          {...options}
        />
      </NextVisitsContext>,
    ),
  );
}
const jobRow = (job: Job, options?: Parameters<typeof workRows>[1]) =>
  workRows({ type: 'standalone-job', job }, options);

test('a work row starts with the next visit, else the planned date, else that it is open', () => {
  expect(jobRow(plannedJob, { visits: { job: VISIT } })).toStartWith(
    'Nächster Einsatz Do., 10.12. 07:30–15:15 Heizung',
  );
  const span = { ...VISIT, endDate: '2026-12-11', endAt: '2026-12-11T14:15:00.000Z' };
  expect(jobRow(plannedJob, { visits: { job: span } })).toStartWith(
    'Nächster Einsatz 10.12., 07:30 – 11.12., 15:15 Heizung',
  );
  expect(jobRow({ ...plannedJob, plannedTime: '08:00' }, { visits: {} })).toStartWith(
    'Geplant 02.11.2026 08:00 Heizung',
  );
  expect(jobRow(unplanned, { visits: {} })).toStartWith('Noch offen Heizung');
  // Without the visits nobody knows whether the job is open.
  expect(jobRow(unplanned)).toStartWith('— Heizung');
});

test('only waiting work misses a date and people', () => {
  expect(jobRow(unplanned, { visits: {} })).toContain('Noch niemand');
  const settled: Partial<Job>[] = [
    { status: 'fertig' },
    { status: 'geparkt' },
    { executionState: 'cancelled' },
  ];
  for (const values of settled) {
    const row = jobRow({ ...unplanned, ...values }, { visits: {} });
    expect(row).toStartWith('— Heizung');
    expect(row).not.toContain('Noch niemand');
  }
  expect(jobRow(unplanned, { visits: {}, isArchive: true })).not.toContain('Noch');
});

test('a work row shows its parking reason, its people and only the parts the company and the page keep', () => {
  const jobAssignmentMap = { job: ['user-1', 'user-2', 'user-3'] };
  const located = { ...unplanned, location: 'Köln' };
  expect(jobRow(located, { jobAssignmentMap })).toContain('AUF-1 · Jo Weber, Jo Brandt +1');
  expect(jobRow(located, { jobAssignmentMap, hideClientColumn: false })).toContain(
    'AUF-1 · WEG Lindenhof, Köln · Jo',
  );
  expect(jobRow({ ...located, status: 'geparkt', parkingReason: 'Material fehlt' })).toContain(
    'AUF-1 · Material fehlt',
  );
  expect(jobRow(located, { visibleColumns: ['nr'] })).toBe('AUF-1');
});

test('a project row shows its planned days and counts all of its jobs', () => {
  const row = (values: Partial<ProjectWithDetails>, visits?: NextVisits) =>
    workRows({ type: 'project', project: { ...project, ...values }, childJobs: [unplanned] }, { visits });
  expect(row({ plannedStartDate: '2026-12-01', plannedEndDate: '2026-12-20' }, { job: VISIT })).toStartWith(
    'Geplant 01.12.2026 – 20.12.2026 Strangsanierung',
  );
  expect(row({}, {})).toStartWith('Noch offen');
  // A visit of one of its jobs means that the project is not open.
  expect(row({}, { job: VISIT })).toStartWith('— Strangsanierung');
  // The employee page lists only the person's jobs of it.
  expect(row({})).toEndWith('5 Aufträge im Projekt, 3 erledigt');
});

test('a page that reads no visits, such as the employee page, gives its lists none', () => {
  const seen: unknown[] = [];
  function ListWithoutVisits() {
    seen.push(useContext(NextVisitsContext));
    return null;
  }
  renderToStaticMarkup(<ListWithoutVisits />);
  // An empty set would count as known visits, and the date filter would match projects through their jobs.
  expect(seen).toEqual([undefined]);
});

test('open Anfragen name the late callback before their state', () => {
  const request: OpenClientRequest = {
    id: 'request-1',
    requestNumber: 'AN-0001',
    summary: 'Heizung fällt aus',
    status: 'in_klaerung',
    receivedAt: '2026-12-09T08:00:00.000Z',
    callbackDueAt: '2026-12-10T09:00:00.000Z',
    callbackOverdue: false,
  };
  const section = (requests: OpenClientRequest[]) =>
    renderToStaticMarkup(<ClientRequestsSection requests={requests} />);
  const open = section([request]);
  expect(open).toContain('href="/anfragen/request-1"');
  expect(text(open)).toBe(
    'Offene Anfragen 1 09.12.2026 Heizung fällt aus Rückruf bis 10.12.2026, 10:00 · AN-0001 In Klärung',
  );
  expect(text(section([{ ...request, callbackOverdue: true }]))).toEndWith('Rückruf überfällig');
  expect(text(section([{ ...request, callbackDueAt: null }]))).toEndWith(
    'Heizung fällt aus AN-0001 In Klärung',
  );
});
