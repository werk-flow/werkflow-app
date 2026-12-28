import { useEffect, useState } from 'react';
import { AuftraegeContent } from '@/components/auftraege/list/auftraege-content';
import { WorkListResults } from '@/components/auftraege/work-list-results';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import { WorkAreaNav, WORK_PRIMARY } from '@/components/auftraege/work-area-nav';
import { ListPage } from '@/components/shared/list-page';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import { jobListHref, jobListQuery } from '@/lib/jobs/list-page';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { job } from './edit-job-boundaries';

declare global {
  interface Window {
    workerListContract?: boolean;
    projectListContract?: boolean;
    officeListContract?: boolean;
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
function AssignedEntries({ jobs }: { jobs: Job[] }) {
  const empty = {
    entries: [],
    total: 0,
    sectionTotal: 0,
    statusCounts: { alle: 0, in_progress: 0, interrupted: 0, not_started: 0 },
  };
  const projects = window.projectListContract ? [project] : [];
  const total = jobs.length + projects.length;
  const active = {
    entries: [
      ...projects.map(({ id }) => ({ id, type: 'project' as const, assignedUserIds: ['worker'] })),
      ...jobs.map(({ id }) => ({ id, type: 'standalone-job' as const, assignedUserIds: ['worker'] })),
    ],
    total,
    sectionTotal: total,
    statusCounts: {
      alle: total,
      not_started: projects.length,
      in_progress: 1,
      interrupted: jobs.length - 1,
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
              undated: window.failedWorkCount ? 'load_failed' : 7,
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
  const [jobs, setJobs] = useState([first, second]);

  const [org, setOrg] = useState('first');
  const [failure, fail] = useState<typeof queries | null>(null);
  useEffect(() => {
    window.restoreWorkRead = () => fail(null);
    window.failWorkRead = (section) =>
      fail(section ? { ...queries, [section]: jobListQuery({ search: 'Pumpe' }) } : queries);
  }, []);

  return (
    <BannerProvider>
      <button onClick={() => setJobs([second])}>Neu zugeteilt</button>
      <button onClick={() => setOrg('second')}>Betrieb wechseln</button>
      <div className="flex">
        {window.projectListContract && <div className="hidden w-62 shrink-0 md:block" />}
        <main className="min-w-0 flex-1" data-field-worker={window.officeListContract ? undefined : ''}>
          <PageActionProvider>
            <PageHeaderSlotProvider>
              <ListPage
                title={
                  window.officeListContract ? ROLE_NAMES['/auftraege'].office : ROLE_NAMES['/auftraege'].field
                }
                {...(window.officeListContract && {
                  nav: <WorkAreaNav />,
                  primary: { kind: 'create' as const, ...WORK_PRIMARY },
                })}
                summary={<PageHeaderSlot />}
                phoneRefresh={{ label: JOB_LIST_REFRESH }}
              >
                {failure ? (
                  <WorkListResults key={org} queries={failure} failedMembers={[]}>
                    {null}
                  </WorkListResults>
                ) : (
                  <WorkListResults key={org} queries={queries}>
                    <AssignedEntries jobs={jobs} />
                  </WorkListResults>
                )}
              </ListPage>
            </PageHeaderSlotProvider>
          </PageActionProvider>
        </main>
      </div>
    </BannerProvider>
  );
}
