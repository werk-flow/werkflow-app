import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import type { ComponentProps } from 'react';

import { WorkRows } from '@/components/auftraege/list/work-rows';
import { ClientRequestsSection } from '@/components/kunden/client-requests-section';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import { sortByShownDate } from '@/lib/jobs/shown-date';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const now = '2026-12-09T08:00:00.000Z';
const job = (id: string, values: Partial<Job> = {}): Job => ({
  id,
  organizationId: 'org-1',
  projectId: null,
  clientId: 'client-1',
  jobNumber: `AUF-${id}`,
  title: 'Pumpe tauschen',
  description: null,
  status: 'nicht_bearbeitet',
  executionState: 'not_started',
  executionVersion: 0,
  priority: 'mittel',
  plannedDate: null,
  plannedTime: null,
  estimatedDurationMinutes: null,
  plannedWorkingMinutes: null,
  actualCompletionDate: null,
  location: 'Köln',
  siteId: null,
  contactId: null,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now,
  ...values,
});

const NEXT_VISITS = {
  timed: { date: '2026-12-10', startAt: '2026-12-10T06:30:00.000Z', endAt: '2026-12-10T14:15:00.000Z' },
  'all-day': { date: '2026-12-10', startAt: null, endAt: null },
};
const workRow = (entry: Job, options: Partial<ComponentProps<typeof WorkRows>> = {}) =>
  text(
    renderToStaticMarkup(
      <WorkRows
        entries={[{ type: 'standalone-job', job: entry }]}
        clientMap={{ 'client-1': 'WEG Lindenhof' }}
        jobAssignmentMap={{ timed: ['user-1', 'user-2', 'user-3'] }}
        nextVisits={NEXT_VISITS}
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
      />,
    ),
  );

test('a work row names the next visit, else the planned date, else that it is open', () => {
  const plannedDate = '2026-11-02';
  expect(workRow(job('timed', { plannedDate }))).toStartWith(
    'Nächster Einsatz Do., 10.12. 07:30–15:15 Pumpe',
  );
  expect(workRow(job('all-day', { plannedDate }))).toStartWith('Nächster Einsatz Do., 10.12. Pumpe');
  expect(workRow(job('none', { plannedDate, plannedTime: '08:00' }))).toStartWith(
    'Geplant 02.11.2026 08:00 Pumpe',
  );
  expect(workRow(job('none'))).toStartWith('Noch offen Pumpe');
  // Without the visits nobody knows whether the job is open.
  expect(workRow(job('none'), { nextVisits: undefined })).toStartWith('— Pumpe');
});

test('a work row shows its people and only the parts the company and the page keep', () => {
  // The customer's own page leaves the customer out, a person's page names it.
  expect(workRow(job('timed'))).toContain('AUF-timed · Jo Weber, Jo Brandt +1');
  expect(workRow(job('timed'), { hideClientColumn: false })).toContain(
    'AUF-timed · WEG Lindenhof, Köln · Jo',
  );
  expect(workRow(job('none'))).toContain('Noch niemand');
  // Finished work misses neither a date nor a person.
  expect(workRow(job('none', { status: 'fertig' }))).toStartWith('— Pumpe tauschen AUF-none Nicht begonnen');
  expect(workRow(job('none'), { isArchive: true })).toStartWith('— Pumpe tauschen AUF-none Nicht begonnen');
  expect(workRow(job('timed'), { visibleColumns: ['nr'] })).toBe('AUF-timed');
});

test('the work stands in the order of the date its rows show', () => {
  const single = (id: string, values?: Partial<Job>): UnifiedListEntry => ({
    type: 'standalone-job',
    job: job(id, values),
  });
  const project = (id: string, childJobs: Job[], plannedEndDate: string | null = null): UnifiedListEntry => {
    const { organizationId, clientId, description, executionVersion, siteId, contactId, createdBy } = job(id);
    const details: ProjectWithDetails = {
      ...{ id, organizationId, clientId, description, executionVersion, siteId, contactId, createdBy },
      createdAt: now,
      updatedAt: now,
      name: id,
      projectNumber: `PRJ-${id}`,
      statusOverride: null,
      executionStateOverride: null,
      executionOverrideReason: null,
      plannedStartDate: null,
      plannedEndDate,
      client: null,
      jobCount: childJobs.length,
      completedJobCount: 0,
      inProgressJobCount: 0,
      parkedJobCount: 0,
    };
    return { type: 'project', project: details, childJobs };
  };
  const entries = [
    single('10'),
    single('9'),
    project('ends', [], '2026-12-20'),
    // Its visit is on the 10th, whatever the plan says.
    single('timed', { plannedDate: '2026-12-24' }),
    single('planned', { plannedDate: '2026-12-10', plannedTime: '07:00' }),
    project('visited', [job('all-day'), job('timed')]),
  ];
  const order = (direction: 'asc' | 'desc', visits: typeof NEXT_VISITS | undefined = NEXT_VISITS) =>
    sortByShownDate(entries, direction, visits).map((entry) =>
      entry.type === 'project' ? entry.project.id : entry.job.id,
    );
  expect(order('asc')).toEqual(['visited', 'planned', 'timed', 'ends', '9', '10']);
  expect(order('desc')).toEqual(['ends', 'timed', 'planned', 'visited', '9', '10']);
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
    'Offene Anfragen 1 09.12.2026 Heizung fällt aus AN-0001 · Rückruf bis 10.12.2026, 10:00 In Klärung',
  );
  expect(text(section([{ ...request, callbackOverdue: true }]))).toEndWith('Rückruf überfällig');
});
