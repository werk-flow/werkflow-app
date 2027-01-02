import { describe, expect, spyOn, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as lifecycle from '@/components/auftraege/lifecycle/work-lifecycle-card-sections';
import { firstOpenWorkspace } from '../../tests/ui-contracts/example-handover';
import * as artifacts from '@/components/auftraege/artifacts/work-artifacts-section';
import { DEFAULT_STALE_NOTICE } from '@/components/shared/stale-region';
import * as groupRead from '@/hooks/use-group-read';
import * as projectTime from '@/components/auftraege/project-detail/use-project-detail-time';
import { JobFilesSection } from '@/components/auftraege/work-pack/job-files-section';
import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { JobDetailContent } from '@/components/auftraege/job-detail/job-detail-content';
import { OfficeProjectContent } from '@/components/auftraege/project-detail/office-project-content';
import { ProjectDetailContent } from '@/components/auftraege/project-detail/project-detail-content';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { UserProfileProvider } from '@/components/user/user-profile-provider';
import type { EmployeeDispatchCard } from '@/lib/dispatch/types';
import type { Job, JobWithDetails, Project } from '@/lib/jobs/types';
import { snapshot, openBlocker } from '@/lib/testing/fixtures/work-lifecycle';
import { inertRouter } from '@/lib/testing/inert-router';
import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import { correctionFactToEntry } from '@/lib/time-corrections/types';
import { jobTimePairs } from '@/lib/time-tracking/activity-intervals';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { contractDocument } from '../../tests/ui-contracts/contract-document';
import { job } from '../../tests/ui-contracts/example-job';

const details = {
  currentUserId: job.createdBy,
  members: [],
  inventoryItems: [],
  inventoryLocations: [],
  initialArtifacts: [],
  instructionItems: [],
  lifecycleSnapshot: null,
  pageStale: false,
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

function jobPage(work: JobWithDetails) {
  return <JobDetailContent {...details} job={work} documents={[]} materialLines={[]} requestEntries={[]} />;
}

function projectPage(
  executionStateOverride: Project['executionStateOverride'],
  jobs: Job[],
  manager = true,
  overrides: Partial<React.ComponentProps<typeof OfficeProjectContent>> = {},
  siteId: string | null = null,
) {
  const project: Project = {
    ...job,
    id: 'project',
    siteId,
    name: 'Heizung erneuern',
    projectNumber: 'PRJ-2026-001',
    statusOverride: null,
    executionStateOverride,
    executionOverrideReason: null,
    plannedStartDate: null,
    plannedEndDate: '2000-01-01',
  };
  const page = {
    ...details,
    project,
    jobs,
    client: null,
    derivedStatus: { statusByJobs: 'nicht_begonnen', progress: 0, trafficLight: 'green' } as const,
    documents: [],
    jobDocumentGroups: [],
    materialSummary: { directLines: [], jobGroups: [], totals: [] },
    scopeSection: null,
    ...overrides,
  };
  if (!manager) return <ProjectDetailContent content={page} ledOverview={null} />;
  return (
    <OfficeProjectContent
      officeFacts={{ location: { site: null, contact: null }, names: {} }}
      originRequest={null}
      workLeadPanel={{ current: null, history: [] }}
      {...page}
    />
  );
}

test('the office project record keeps the next step, jobs, files, material and history together', () => {
  const view = (manager: boolean, members: [] | null, jobs = [job]) =>
    renderDetails(
      projectPage(null, jobs, manager, {
        members,
        lifecycleSnapshot: snapshot({ targetType: 'project', targetId: 'project' }),
      }),
    );
  const page = view(true, []);
  for (const item of [
    'data-pattern="record-page"',
    'data-pattern-region="next"',
    'Auftrag hinzufügen',
    'Zuweisen',
    'id="arbeitsverlauf"',
    'href="#projektmaterial"',
    'id="projektmaterial"',
    'href="#qualifikationen"',
    'id="qualifikationen"',
  ])
    expect(page.includes(item), item).toBe(true);
  expect(page.split('>Ausführung starten<')).toHaveLength(2);
  const empty = view(true, [], []);
  expect(empty).toContain('Nächster Schritt: Auftrag hinzufügen');
  expect(empty.split('>Auftrag hinzufügen<')).toHaveLength(2);
  expect(empty).toContain('>Ausführung starten<');
  const failed = view(true, null, []);
  expect(failed.includes('Auftrag hinzufügen')).toBe(false);
  expect(failed.includes('Zuweisen')).toBe(true);
  const employee = view(false, []);
  expect(employee.includes('Deine Aufträge in diesem Projekt')).toBe(true);
  expect(employee.includes('Auftrag hinzufügen')).toBe(false);
});

test('a stale project step leaves first-job creation and handover available outside the stale region', () => {
  const sections = lifecycle.workLifecycleCardSections;
  const stale = spyOn(lifecycle, 'workLifecycleCardSections').mockImplementation((props, tab) =>
    sections({ ...props, view: { ...props.view, isStale: true } }, tab),
  );
  try {
    const page = renderDetails(
      projectPage(null, [], true, {
        lifecycleSnapshot: snapshot({ targetType: 'project', targetId: 'project' }),
      }),
    );
    expect(page.split('Aufträge in diesem Projekt')[1]?.includes('>Auftrag hinzufügen<')).toBe(true);
    expect(
      completedProject(true).split('data-testid="work-handover-summary"')[1]?.includes('>Übergabe prüfen<'),
    ).toBe(true);
  } finally {
    stale.mockRestore();
  }
});

const projectWorkspace: WorkHandoverWorkspace = {
  ...firstOpenWorkspace(false),
  targetType: 'project',
  targetId: 'project',
};

function completedProject(
  reviewer: boolean,
  handoverWorkspace: WorkHandoverWorkspace | 'not_reviewer' | null = reviewer
    ? projectWorkspace
    : 'not_reviewer',
) {
  return renderDetails(
    projectPage('execution_complete', [job], true, {
      lifecycleSnapshot: snapshot({
        targetType: 'project',
        targetId: 'project',
        executionState: 'execution_complete',
      }),
      handoverWorkspace,
    }),
  );
}

test('only the project reviewer sees the handover link as the next step, exactly once', () => {
  const page = completedProject(true);
  const href = 'href="/auftraege/projekt/PRJ-2026-001/uebergabe"';
  expect(page.includes('Nächster Schritt: Übergabe prüfen')).toBe(true);
  expect(page.split(href)).toHaveLength(2);
  expect(page.indexOf(href)).toBeLessThan(page.indexOf('Aufträge in diesem Projekt'));
  const other = completedProject(false);
  expect(other.includes(href)).toBe(false);
  expect(other).toContain('Nächster Schritt: Ausführung abgeschlossen');
});

test('a released Übergabe stays open to look at, and is no next step', () => {
  const page = renderDetails(
    projectPage('handed_over', [job], true, {
      lifecycleSnapshot: snapshot({
        targetType: 'project',
        targetId: 'project',
        executionState: 'handed_over',
      }),
      handoverWorkspace: { ...projectWorkspace, executionState: 'handed_over', packageState: 'released' },
    }),
  );
  expect(page.split('href="/auftraege/projekt/PRJ-2026-001/uebergabe"')).toHaveLength(2);
  expect(page.split('data-testid="work-handover-summary"')[1]).toContain('>Übergabe ansehen<');
  expect(page).toContain('Nächster Schritt: Keine offene Aktion');
});

test('a failed refresh keeps the last Übergabe with its retry, and recommends it no longer', () => {
  const read = groupRead.useGroupRead;
  const last = spyOn(groupRead, 'useGroupRead').mockImplementation((value, key) => {
    const answer = read(value, key);
    // The only failed read of this page is the Übergabe's. Its last answer for this project stays.
    return value === null && key === 'project'
      ? Object.assign(answer, { shown: projectWorkspace, stale: { ...answer.stale, stale: true } })
      : answer;
  });
  try {
    const page = completedProject(true, null);
    expect(page).toContain('Nächster Schritt: Ausführung abgeschlossen');
    const kept = page.split('data-testid="work-handover-summary"');
    expect(kept).toHaveLength(2);
    const region = kept[0]?.slice(kept[0].lastIndexOf('data-stale="true"'));
    expect(region).toContain(DEFAULT_STALE_NOTICE);
    expect(region).toContain('>Erneut versuchen<');
  } finally {
    last.mockRestore();
  }
});

test('a cancelled project keeps its material with the stock actions', () => {
  const page = renderDetails(
    projectPage('cancelled', [job], true, {
      lifecycleSnapshot: snapshot({
        targetType: 'project',
        targetId: 'project',
        executionState: 'cancelled',
      }),
    }),
  );
  expect(page.split('id="projektmaterial"')[1]).toContain('aria-label="Weitere Materialaktionen"');
});

test('the office project lists the files of its jobs', () => {
  const page = renderDetails(
    projectPage(null, [job], true, {
      jobDocumentGroups: [
        {
          jobId: 'child',
          jobNumber: 'A-77',
          jobTitle: 'Kessel tauschen',
          documents: [contractDocument('child-file', 'Wartungsplan.pdf')],
        },
      ],
    }),
  );
  expect(page.split('A-77 · Kessel tauschen')[1]).toContain('1 Datei');
});

test('the office project shows the site access note and each job’s own team', () => {
  const work = { ...job, jobNumber: 'A-42', plannedDate: null };
  const jobs = [work, { ...work, id: 'other', jobNumber: 'A-43' }];
  const facts = {
    location: {
      site: {
        id: 'hof',
        name: 'Werkstatt',
        street: null,
        postalCode: null,
        city: null,
        accessNotes: 'Seitentor',
      },
      contact: null,
    },
    names: { [job.id]: ['Team Nord'], other: ['Team Süd'] },
  };
  for (const manager of [true, false]) {
    const page = renderDetails(projectPage(null, jobs, manager, { officeFacts: facts }, 'hof'));
    expect(page.includes('Seitentor')).toBe(manager);
    expect(page.includes('Team Nord')).toBe(manager);
    if (manager) {
      const first = page.split('href="/auftraege/projekt/PRJ-2026-001/A-42"')[1]?.split('</a>')[0];
      expect(first).toContain('Team Nord');
      expect(first).not.toContain('Team Süd');
      expect(first).toContain('Ohne Termin');
    }
  }
});

test('a failed document read shows in the files and in the document choice of a report, for both views', () => {
  for (const manager of [true, false]) {
    const section = spyOn(artifacts, 'WorkArtifactsSection').mockImplementation(() => <></>);
    try {
      const page = renderDetails(projectPage(null, [job], manager, { documents: null }));
      expect(page).toContain('Dokumente konnten nicht geladen werden');
      expect(section.mock.calls[0]?.[0].documentsFailure?.message).toBe(
        'Dokumente und Bilder konnten nicht geladen werden',
      );
    } finally {
      section.mockRestore();
    }
  }
});

test('a numbered report signature stays in the documents and out of field and office photos', () => {
  const signature = contractDocument('signature', 'Unterschrift.png');
  signature.category = 'photo';
  signature.displayName = 'Unterschrift (1).png';
  const documents = [
    signature,
    contractDocument('pump', 'Pumpe.png'),
    contractDocument('plate', 'Typenschild.png'),
  ];
  const field = renderDetails(
    <JobFilesSection jobId={job.id} documents={documents} evidenceRequirements={[]} readOnly={false} />,
  );
  const [photos, files] = field.split('aria-label="Dokumente"');
  expect(photos?.replace(/<[^>]+>/g, '')).toContain('Fotos2');
  expect(photos).not.toContain('Unterschrift');
  expect(files).toContain(signature.displayName);
  expect(files).toContain('Unterschrift · 64 B');
  expect(renderDetails(projectPage(null, [job], true, { documents }))).toContain('2 Fotos · 02.11.2026');
});

test('the office project keeps its photos together and says its schedule beside one lamp group', () => {
  const documents = ['Plan.pdf', 'Kessel.png', 'Pumpe.png'].map((name) => contractDocument(name, name));
  const office = renderDetails(projectPage(null, [job], true, { documents }));
  expect(office).toContain('2 Fotos · 02.11.2026');
  expect(office.split('aria-label="Stark verzögert"').length - 1).toBe(1);
  expect(office).toContain('<span>Stark verzögert</span>');
  expect(renderDetails(projectPage(null, [job], false, { documents }))).not.toContain('2 Fotos');
});

test('the field worker’s photos count what the office asked for, and a job that asks for none its photos', () => {
  const requirement = { id: 'pump', description: 'Alte Pumpe', documentCategory: 'photo', fulfillment: null };
  const fulfillment = { id: 'done', documentId: 'Kessel.png', artifactRevisionId: null, version: 1 };
  const asked = [requirement, { ...requirement, id: 'boiler', fulfillment }];
  const report = { ...requirement, id: 'report', documentCategory: 'report', fulfillment };
  for (const [evidenceRequirements, count] of [
    [asked, 'Fotos1 von 2'],
    [[...asked, report], 'Fotos1 von 2'],
    [[report], 'Fotos3'],
    [[], 'Fotos3'],
    // Unread steps: no number stands between the heading and its button.
    [null, 'FotosFoto'],
  ] as const) {
    const page = renderDetails(
      <JobFilesSection
        jobId={job.id}
        documents={['Kessel.png', 'Pumpe.png', 'Ventil.png'].map((name) => contractDocument(name, name))}
        evidenceRequirements={evidenceRequirements && [...evidenceRequirements]}
        readOnly={false}
      />,
    );
    expect(page.replace(/<[^>]+>/g, '')).toContain(count);
  }
});

test('a cancelled project offers no start or new points and keeps parking only in the list', () => {
  const parking = { ...openBlocker('parking'), job_id: null, project_id: 'project', details: 'Gerät fehlt' };
  const blocker = { ...parking, id: 'second', kind: 'blocker' as const };
  for (const executionState of ['not_started', 'cancelled'] as const) {
    const render = (blockers: (typeof parking)[]) =>
      renderDetails(
        projectPage(null, [job], true, {
          lifecycleSnapshot: snapshot({
            targetType: 'project',
            targetId: 'project',
            executionState,
            blockers,
          }),
        }),
      );
    const active = executionState !== 'cancelled';
    const empty = render([]);
    for (const text of ['Startbereit', 'Blocker hinzufügen', 'Voraussetzung hinzufügen'])
      expect(empty.includes(text)).toBe(active);
    const page = render([parking, blocker]);
    expect(page.includes('Gerät fehlt')).toBe(true);
    expect(page.split('>Geparkt<').length - 1).toBe(active ? 2 : 1);
    expect(page.includes('>1 Blocker<')).toBe(active);
    expect(page.includes('Parkgrund prüfen')).toBe(active);
  }
});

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

  test('employees have no template action even on open work', () => {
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
