import { useEffect, useState } from 'react';
import { AuftraegeContent } from '@/components/auftraege/list/auftraege-content';
import { WorkListResults } from '@/components/auftraege/work-list-results';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { OfficeJobList } from '@/components/loading-states/auftraege-page-skeleton';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { ListPage } from '@/components/shared/list-page';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import { jobListHref, jobListQuery } from '@/lib/jobs/list-page';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { job } from './example-job';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { CREATED_JOB_ID, createdJob } from './worker-job-list-boundaries';

declare global {
  interface Window {
    workerListContract?: boolean;
    projectListContract?: boolean;
    officeListContract?: boolean;
    /** The page holds the project alone; its two undated jobs are not on it. */
    projectAloneContract?: boolean;
    /** The route's loading view in place of the list, until the list is read. */
    showWorkLoading: (loading: boolean) => void;
    restoreWorkRead: () => void;
    failWorkRead: (section?: keyof typeof queries) => void;
  }
}

const first: Job = {
  ...job,
  clientId: 'customer',
  description: 'Interne Notiz',
  location: 'Hafenweg 12',
  plannedDate: '2026-12-28',
  executionState: 'interrupted',
};
const second: Job = {
  ...job,
  id: 'other',
  jobNumber: 'AUF-2026-156',
  title: 'Pumpe prüfen',
  executionState: 'in_progress',
};

const project: ProjectWithDetails = {
  id: 'project',
  organizationId: first.organizationId,
  clientId: 'customer',
  name: 'Heizzentrale erneuern',
  description: null,
  projectNumber: 'PR-2026-007',
  statusOverride: null,
  executionStateOverride: null,
  executionVersion: 1,
  executionOverrideReason: null,
  plannedStartDate: '2026-12-28',
  plannedEndDate: '2027-01-08',
  client: null,
  siteId: null,
  contactId: null,
  createdBy: first.createdBy,
  createdAt: first.createdAt,
  updatedAt: first.updatedAt,
  jobCount: 2,
  completedJobCount: 1,
  inProgressJobCount: 0,
  parkedJobCount: 0,
};
const queries = {
  active: jobListQuery({ direction: 'asc' }),
  parked: jobListQuery(),
  archived: jobListQuery({ enabled: false }),
};
/** What the server counts beyond the rows it brings: the entries of other pages, all of them not started. */
type Elsewhere = { entries: number; undated: number };
function AssignedEntries({
  jobs,
  projects,
  elsewhere,
}: {
  jobs: Job[];
  projects: ProjectWithDetails[];
  elsewhere: Elsewhere;
}) {
  const empty = {
    entries: [],
    total: 0,
    statusCounts: { alle: 0, in_progress: 0, interrupted: 0, not_started: 0 },
  };
  const total = jobs.length + projects.length + elsewhere.entries;
  const withState = (state: Job['executionState']) =>
    jobs.filter((entry) => entry.executionState === state).length;
  const active = {
    entries: [
      ...projects.map(({ id }) => ({ id, type: 'project' as const, assignedUserIds: ['worker'] })),
      ...jobs.map(({ id }) => ({ id, type: 'standalone-job' as const, assignedUserIds: ['worker'] })),
    ],
    total,
    statusCounts: {
      alle: total,
      not_started: projects.length + withState('not_started') + elsewhere.entries,
      in_progress: withState('in_progress'),
      interrupted: withState('interrupted'),
      // Other pages hold undated work too. The created job counts once the server knows it.
      ...(window.officeListContract && {
        undated: elsewhere.undated + jobs.filter(({ id }) => id === CREATED_JOB_ID).length,
      }),
    },
  };
  return (
    <AuftraegeContent
      jobs={jobs}
      projects={projects}
      members={[{ userId: 'worker', firstName: 'Lara', lastName: 'Stein', role: 'employee' }]}
      jobAssignmentMap={{}}
      clientMap={{ customer: 'Gärtnerei' }}
      visibleColumns={DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS}
      isAdminOrManager={Boolean(window.officeListContract)}
      office={
        window.officeListContract
          ? {
              organizationId: first.organizationId,
              planHref: jobListHref({ active: { undated: true } }),
            }
          : undefined
      }
      interruptedHref={jobListHref({ active: { status: 'interrupted' } })}
      pagination={{ pages: { active, parked: empty, archived: empty }, queries }}
    />
  );
}

export function WorkerJobListFixture() {
  const [jobs, setJobs] = useState(window.projectAloneContract ? [] : [first, second]);
  const [projects, setProjects] = useState(() => {
    if (window.projectAloneContract) return [{ ...project, completedJobCount: 0 }];
    return window.projectListContract ? [project] : [];
  });
  const [elsewhere, setElsewhere] = useState<Elsewhere>({
    entries: 0,
    undated: window.projectAloneContract ? 0 : 7,
  });

  const [org, setOrg] = useState('first');
  const [failure, fail] = useState<typeof queries | null>(null);
  const [loading, showLoading] = useState(false);
  const [memberships] = useState(() => [
    {
      orgId: first.organizationId,
      name: 'Musterbetrieb Haustechnik GmbH',
      uniqueCode: first.organizationId,
      role: window.officeListContract ? ('buero' as const) : ('employee' as const),
      joinedAt: '2026-09-01T00:00:00Z',
    },
  ]);
  useEffect(() => {
    window.showWorkLoading = showLoading;
    window.restoreWorkRead = () => fail(null);
    window.failWorkRead = (section) =>
      fail(section ? { ...queries, [section]: jobListQuery({ search: 'Pumpe' }) } : queries);
    const readAgain = () => {
      if (!window.uiContractWrites.calls.some(({ kind }) => kind === 'delete-project')) return;
      setProjects([]);
      setElsewhere((now) => ({ entries: now.entries + 2, undated: now.undated + 2 }));
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, readAgain);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, readAgain);
  }, []);

  const results = loading ? (
    <OrganizationProvider
      initialMemberships={memberships}
      initialActiveOrgId={first.organizationId}
      initialActiveOrgCookieNeedsSync={false}
    >
      <AuftraegeContentSkeleton />
    </OrganizationProvider>
  ) : failure ? (
    <WorkListResults
      key={org}
      queries={failure}
      failure={{
        members: [],
        officeColumns: window.officeListContract ? DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS : null,
      }}
    >
      {null}
    </WorkListResults>
  ) : (
    <WorkListResults key={org} queries={queries}>
      <AssignedEntries jobs={jobs} projects={projects} elsewhere={elsewhere} />
    </WorkListResults>
  );
  return (
    <BannerProvider>
      <button onClick={() => setJobs([second])}>Neu zugeteilt</button>
      <button onClick={() => setJobs([first, second, createdJob()])}>Neu geladen</button>
      <button
        onClick={() => {
          setJobs([first, second]);
          setElsewhere({ entries: 1, undated: 8 });
        }}
      >
        Auf anderer Seite geladen
      </button>
      <button onClick={() => setOrg('second')}>Betrieb wechseln</button>
      <div className="flex">
        {window.projectListContract && <div className="hidden w-62 shrink-0 md:block" />}
        <main className="min-w-0 flex-1" data-field-worker={window.officeListContract ? undefined : ''}>
          <PageHeaderSlotProvider>
            {window.officeListContract ? (
              <OfficeJobList>{results}</OfficeJobList>
            ) : (
              <PageActionProvider>
                <ListPage
                  title={ROLE_NAMES['/auftraege'].field}
                  summary={<PageHeaderSlot />}
                  phoneRefresh={{ label: JOB_LIST_REFRESH }}
                >
                  {results}
                </ListPage>
              </PageActionProvider>
            )}
          </PageHeaderSlotProvider>
        </main>
      </div>
    </BannerProvider>
  );
}
