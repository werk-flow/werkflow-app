import { useState } from 'react';
import { AuftraegeContent } from '@/components/auftraege/list/auftraege-content';
import { WorkListResults } from '@/components/auftraege/work-list-results';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import { ListPage } from '@/components/shared/list-page';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import { jobListHref, jobListQuery } from '@/lib/jobs/list-page';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import type { Job } from '@/lib/jobs/types';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { job } from './edit-job-boundaries';

declare global {
  interface Window {
    workerListContract?: boolean;
  }
}

const first: Job = {
  ...job,
  clientId: 'customer',
  description: 'Interne Notiz',
  location: 'Hafenweg 12',
  executionState: 'interrupted',
};
const second: Job = {
  ...job,
  id: 'other',
  jobNumber: 'AUF-2026-156',
  title: 'Pumpe prüfen',
  executionState: 'in_progress',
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
  const active = {
    entries: jobs.map(({ id }) => ({ id, type: 'standalone-job' as const, assignedUserIds: ['worker'] })),
    total: jobs.length,
    sectionTotal: jobs.length,
    statusCounts: { alle: jobs.length, not_started: 0, in_progress: 1, interrupted: jobs.length - 1 },
  };
  return (
    <AuftraegeContent
      jobs={jobs}
      projects={[]}
      members={[]}
      jobAssignmentMap={{}}
      clientMap={{ customer: 'Gärtnerei' }}
      visibleColumns={DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS}
      isAdminOrManager={false}
      interruptedHref={jobListHref({ active: { status: 'interrupted' } })}
      pagination={{
        pages: { active, parked: empty, archived: empty },
        queries,
      }}
    />
  );
}

export function WorkerJobListFixture() {
  const [jobs, setJobs] = useState([first, second]);
  const [failed, setFailed] = useState(false);
  const [org, setOrg] = useState('first');
  return (
    <BannerProvider>
      <button onClick={() => setJobs([second])}>Neu zugeteilt</button>
      <button onClick={() => setFailed(true)}>Lesefehler</button>
      <button onClick={() => setOrg('second')}>Betrieb wechseln</button>
      <main data-field-worker="">
        <PageActionProvider>
          <PageHeaderSlotProvider>
            <ListPage
              title={ROLE_NAMES['/auftraege'].field}
              summary={<PageHeaderSlot />}
              phoneRefresh={{ label: JOB_LIST_REFRESH }}
            >
              {failed ? (
                <WorkListResults
                  key={org}
                  failed={{ queries: { ...queries, active: jobListQuery({ search: 'Pumpe' }) }, members: [] }}
                >
                  {null}
                </WorkListResults>
              ) : (
                <WorkListResults key={org}>
                  <AssignedEntries jobs={jobs} />
                </WorkListResults>
              )}
            </ListPage>
          </PageHeaderSlotProvider>
        </PageActionProvider>
      </main>
    </BannerProvider>
  );
}
