import { describe, expect, spyOn, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as artifacts from '@/components/auftraege/artifacts/work-artifacts-section';
import * as projectTime from '@/components/auftraege/project-detail/use-project-detail-time';
import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { JobDetailContent } from '@/components/auftraege/job-detail/job-detail-content';
import { ProjectDetailContent } from '@/components/auftraege/project-detail/project-detail-content';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { figureClass } from '@/components/ui/figure';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';
import type { Job, JobWithDetails, Project } from '@/lib/jobs/types';
import { inertRouter } from '@/lib/testing/inert-router';
import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { correctionFactToEntry } from '@/lib/time-corrections/types';
import { jobTimePairs } from '@/lib/time-tracking/activity-intervals';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

const details = {
  currentUserId: job.createdBy,
  members: [],
  inventoryItems: [],
  inventoryLocations: [],
  initialArtifacts: [],
  instructionItems: [],
  lifecycleSnapshot: null,
  handoverWorkspace: 'not_reviewer' as const,
};

function renderDetails(page: ReactElement) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <BannerProvider>
          <OrganizationProvider
            initialMemberships={[]}
            initialActiveOrgId={null}
            initialActiveOrgCookieNeedsSync={false}
          >
            <UserProfileProvider>{page}</UserProfileProvider>
          </OrganizationProvider>
        </BannerProvider>
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );
}

function offersTemplate(page: ReactElement) {
  return renderDetails(page).includes('Vorlage anwenden');
}

function jobPage(work: JobWithDetails, manager = true) {
  return (
    <JobDetailContent
      {...details}
      isAdminOrManager={manager}
      job={work}
      documents={[]}
      materialLines={[]}
      requestEntries={[]}
    />
  );
}

function projectPage(executionStateOverride: Project['executionStateOverride'], jobs: Job[], manager = true) {
  const project: Project = {
    ...job,
    id: 'project',
    name: 'Heizung erneuern',
    projectNumber: 'PRJ-2026-001',
    statusOverride: null,
    executionStateOverride,
    executionOverrideReason: null,
    plannedStartDate: null,
    plannedEndDate: '2000-01-01',
  };
  return (
    <ProjectDetailContent
      {...details}
      isAdminOrManager={manager}
      project={project}
      jobs={jobs}
      client={null}
      derivedStatus={{ statusByJobs: 'nicht_begonnen', progress: 0, trafficLight: 'green' }}
      projectDocuments={[]}
      jobDocumentGroups={[]}
      materialSummary={{ directLines: [], jobGroups: [], totals: [] }}
      workLeadPanel={null}
      ledOverview={null}
      scopeSection={null}
    />
  );
}

test('the project card counts work cancelled while running separately', () => {
  const done: Job = { ...job, status: 'fertig', executionState: 'execution_complete' };
  const page = renderDetails(
    projectPage(null, [
      done,
      { ...done, id: 'second' },
      { ...job, id: 'third', status: 'in_bearbeitung', executionState: 'cancelled' },
    ]),
  );
  expect(page).toContain('2 von 2 Aufträgen abgeschlossen');
  expect(page).toContain('100%');
  expect(page).toContain('Im Zeitplan');
  expect(page).not.toContain('1 in Bearbeitung');
  expect(page).toContain('1 storniert');
});

test('a project with only cancelled jobs offers no shop and shows no zero of zero', () => {
  const active = renderDetails(projectPage(null, [job]));
  expect(active).toContain('Im Shop bestellen');
  expect(active).not.toContain('0 storniert');
  const cancelled: Job[] = [{ ...job, executionState: 'cancelled' }];
  expect(renderDetails(projectPage(null, cancelled, false))).not.toContain('1 storniert');
  const page = renderDetails(projectPage(null, cancelled));
  expect(page).toContain('1 storniert');
  expect(page).not.toContain('Im Shop bestellen');
  expect(page).not.toContain('von 0 Aufträgen');
});

describe('Vorlage anwenden', () => {
  const cases = [
    ['not_started', true],
    ['in_progress', true],
    ['interrupted', true],
    ['execution_complete', false],
    ['handed_over', false],
    ['cancelled', false],
  ] as const;

  for (const [state, offered] of cases) {
    const action = offered ? 'offers' : 'omits';
    test(`a job in ${state} ${action} the template`, () => {
      expect(offersTemplate(jobPage({ ...job, executionState: state }))).toBe(offered);
    });
    test(`a project set to ${state} ${action} the template`, () => {
      expect(offersTemplate(projectPage(state, [job]))).toBe(offered);
    });
  }

  const finished: JobWithDetails = { ...job, status: 'fertig', executionState: null };

  test('a finished legacy job offers no template', () => {
    expect(offersTemplate(jobPage(finished))).toBe(false);
  });

  test('a project without its own state offers no template when all jobs are done', () => {
    expect(
      offersTemplate(projectPage(null, [finished, { ...job, id: 'second', executionState: 'handed_over' }])),
    ).toBe(false);
  });

  test('one open job keeps the template available without a project override', () => {
    expect(offersTemplate(projectPage(null, [finished, { ...job, id: 'second' }]))).toBe(true);
  });

  test('a direct employee call renders none of the office job page', () => {
    expect(renderDetails(jobPage(job, false))).toBe('');
  });

  test('employees have no template action even on open work', () => {
    expect(offersTemplate(jobPage(job, false))).toBe(false);
    expect(offersTemplate(projectPage(null, [job], false))).toBe(false);
  });
});

function projectSources(entries: TimeEntry[]) {
  const { useProjectDetailTime } = projectTime;
  const time = spyOn(projectTime, 'useProjectDetailTime').mockImplementation((projectId, jobs) => ({
    ...useProjectDetailTime(projectId, jobs),
    projectTimeEntries: [{ jobId: job.id, jobTitle: 'Heizung', entries }],
  }));
  const section = spyOn(artifacts, 'WorkArtifactsSection').mockImplementation(() => <></>);
  try {
    renderDetails(projectPage(null, [job]));
    return section.mock.calls[0]?.[0].timeEntryOptions;
  } finally {
    section.mockRestore();
    time.mockRestore();
  }
}

describe('project evidence time sources', () => {
  const jobId = job.id;
  const resumed = Date.parse('2026-11-02T10:30:00+01:00');
  const now = new Date('2026-11-02T11:00:00+01:00');

  test('only the recorded start is offered alongside a correction and a job change marker', () => {
    const start = Date.parse('2026-11-02T07:00:00+01:00');
    const corrected = correctionFactToEntry(correctionFact('start', 'clock_in', start, { jobId }), {
      applicationId: 'approved-correction',
      appliedAt: '2026-11-03T08:00:00Z',
      appliedBy: 'office',
      sourceFingerprint: 'version',
    });
    const id = '9a000000-0000-4000-8000-000000000022';
    const recorded = recordedEntry(id, 'clock_in', resumed, { jobId });
    const next = recordedEntry('next', 'clock_in', Date.parse('2026-11-02T10:45:00+01:00'), {
      jobId: 'other',
    });
    const entries = jobTimePairs([corrected, recorded, next], jobId, now, new Set());
    expect(projectSources(entries)).toEqual([
      { id, sourceType: 'time_entry', label: 'Heizung · 02.11.2026, 10:30' },
    ]);
  });

  test('live work after a break links the segment at its Berlin start time', () => {
    const canonicalSegmentId = '9a000000-0000-4000-8000-000000000023';
    const live = recordedEntry('slice', 'break_end', resumed, {
      jobId,
      canonicalSegmentId,
      sourceKind: 'canonical_segment',
    });
    const pause = recordedEntry('pause', 'break_start', Date.parse('2026-11-02T10:00:00+01:00'));
    const entries = jobTimePairs([pause, live], jobId, now, new Set());
    expect(projectSources(entries)).toEqual([
      { id: canonicalSegmentId, sourceType: 'time_segment', label: 'Heizung · 02.11.2026, 10:30' },
    ]);
  });
});

const dayVisit = {
  dispatchId: 'visit',
  revisionNumber: 1,
  targetKind: 'occurrence',
  startAt: null,
  endAt: null,
  startDate: '2001-01-05',
  endDateExclusive: '2001-01-06',
  locationText: null,
  note: null,
  committedToCustomer: false,
  committedWindowText: null,
  myState: 'ausstehend',
  myOpenChallengeReason: null,
} satisfies EmployeeDispatchCard;

const fieldJob = projectFieldWorkPackJob({ ...job, plannedDate: '2001-01-04', plannedTime: '08:00:00' });

for (const [state, cards, expected] of [
  ['failed read', undefined, 'Termin nicht verfügbar'],
  ['successful empty read', [], '04.01.2001'],
  ['date-only visit', [dayVisit], '05.01.2001'],
  [
    'multiple visits',
    [dayVisit, { ...dayVisit, dispatchId: 'next', startDate: '2001-01-06', endDateExclusive: '2001-01-07' }],
    'Mehrere Einsätze',
  ],
] as const) {
  test(`only a successful empty dispatch read falls back to the job appointment (${state})`, () => {
    const { schedule, planning } = fieldVisit(fieldJob, cards, undefined);
    for (const section of [schedule, planning]) {
      const html = renderToStaticMarkup(section);
      expect(html).toContain(expected);
      expect(html.includes('04.01.2001')).toBe(cards?.length === 0);
      expect(html.includes('08:00')).toBe(cards?.length === 0);
    }
  });
}

const customerJob = {
  ...fieldJob,
  customerName: 'Beispiel GmbH',
  customerPhone: '030 555 0142',
  contactName: null,
  contactPhone: null,
  contactRole: null,
};
const contactJob = { ...customerJob, contactName: 'Anne Muster', contactRole: 'Hausverwaltung' };
const reachableContact = { ...contactJob, contactPhone: '+49 (0) 30 555 0103' };

for (const [state, work, recipient, href] of [
  ['contact without a number', contactJob, 'Beispiel GmbH', 'tel:0305550142'],
  ['contact with a number', reachableContact, 'Anne Muster', 'tel:+49305550103'],
  ['customer only', customerJob, 'Beispiel GmbH', 'tel:0305550142'],
] as const) {
  test(`both field call links name the person they dial (${state})`, () => {
    const { quick, contact } = fieldVisit(work, [], undefined);
    const action = renderToStaticMarkup(quick);
    const details = renderToStaticMarkup(contact);
    const phone = work.contactPhone ?? work.customerPhone;
    for (const html of [action, details]) expect(html).toContain(`href="${href}"`);
    expect(action).toContain(`aria-label="${recipient} anrufen"`);
    expect(details).toContain(`aria-label="${phone} (${recipient})"`);
    expect(details).toContain(`>${phone}</a>`);
    if (work.contactName) {
      expect(details).toContain('>Kontakt</p>');
      expect(details).toContain('>Anne Muster</p>');
      expect(details).toContain('>Hausverwaltung</p>');
    }
    expect(details).toContain('Beispiel GmbH</p>');
    if (work.contactName && !work.contactPhone) expect(details).toContain('Kunde: Beispiel GmbH');
  });
}

test('without either number the field job keeps the identities and offers no call', () => {
  const { quick, contact } = fieldVisit({ ...contactJob, customerPhone: null }, [], undefined);
  const details = renderToStaticMarkup(contact);
  expect(renderToStaticMarkup(quick)).not.toContain('Anrufen');
  expect(details).not.toContain('tel:');
  expect(details).toContain('Anne Muster');
  expect(details).toContain('Beispiel GmbH');
});

test('the field summary and details show the actual visit range in the surrounding text face', () => {
  const visit = {
    ...dayVisit,
    startDate: null,
    endDateExclusive: null,
    startAt: '2001-01-05T06:30:00Z',
    endAt: '2001-01-05T11:00:00Z',
  };
  const { schedule, planning } = fieldVisit(fieldJob, [visit], undefined);
  for (const section of [schedule, planning]) {
    const html = renderToStaticMarkup(section);
    expect(html).toContain('05.01.2001');
    expect(html).toContain('07:30–12:00');
    expect(html).not.toContain('08:00');
    expect(html).not.toContain(figureClass('entry'));
  }
});
