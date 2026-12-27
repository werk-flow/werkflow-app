import { expect, test } from 'bun:test';
import { useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { jobDate, NextVisitsContext } from '@/components/auftraege/list/job-date';
import { auftraegeColumns } from '@/components/auftraege/list/unified-auftraege-columns';
import { UnifiedAuftraegeMobileCards } from '@/components/auftraege/list/unified-auftraege-mobile-cards';
import { UnifiedAuftraegeJobRowCells } from '@/components/auftraege/list/unified-auftraege-row-cells';
import { ClientRequestsSection } from '@/components/kunden/client-requests-section';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job } from '@/lib/jobs/types';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';

const text = (markup: string) =>
  markup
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

test('open Anfragen name the late callback before their state, and the section hides without any', () => {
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
  expect(section([])).toBe('');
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
