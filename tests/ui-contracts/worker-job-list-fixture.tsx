import { useState } from 'react';
import { WorkListFigures } from '@/components/auftraege/work-list-figures';
import { WorkListResults } from '@/components/auftraege/work-list-results';
import { useWorkListPreview } from '@/components/auftraege/use-work-list-preview';
import { ListPage } from '@/components/shared/list-page';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import { jobListHref } from '@/lib/jobs/list-page';
import { jobDetailHref } from '@/lib/jobs/routes';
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

function AssignedEntries({ jobs }: { jobs: Job[] }) {
  const preview = useWorkListPreview(
    jobs.map((job) => ({ type: 'standalone-job', job })),
    { customer: 'Gärtnerei' },
    'active',
  );
  return (
    <>
      <WorkListFigures
        figures={{
          counts: { alle: jobs.length, not_started: 0, in_progress: 1, interrupted: jobs.length - 1 },
          interruptedHref: jobListHref({ active: { status: 'interrupted' } }),
        }}
      />
      {jobs.map((item) => (
        <div key={item.id}>
          <a ref={preview.selectedId === item.id ? preview.link : undefined} href={jobDetailHref(item)}>
            {item.title}
          </a>
          {preview.onPreview && (
            <button onClick={() => preview.onPreview?.(item.id)}>Zeige {item.jobNumber}</button>
          )}
        </div>
      ))}
      {preview.detail && <aside>{preview.detail}</aside>}
    </>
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
            <ListPage title={ROLE_NAMES['/auftraege'].field} summary={<PageHeaderSlot />}>
              <WorkListResults key={org}>{failed ? null : <AssignedEntries jobs={jobs} />}</WorkListResults>
            </ListPage>
          </PageHeaderSlotProvider>
        </PageActionProvider>
      </main>
    </BannerProvider>
  );
}
