// The office job page with its real regions and pickers. The spec fails reads of the page and a route
// refresh, from a region's own retry too, renders the page again with what the server then answers.
import { useEffect, useState } from 'react';

import { OfficeJobPage } from '@/components/auftraege/job-detail/job-detail-content-loader';
import type { JobServerReads } from '@/components/auftraege/job-detail/use-job-reads';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { JobWithDetails } from '@/lib/jobs/types';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { contractDocument } from './document-upload-boundaries';
import { job as firstJob } from './edit-job-boundaries';
import { instructionSteps } from './instruction-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { materialContractItem, materialContractLocation, takenContractLine } from './material-boundaries';
import { approvedCustomerReport } from './work-artifact-boundaries';

declare global {
  interface Window {
    uiContractOfficeJob?: {
      /** The reads that fail in the next answer; `job` fails the whole page. */
      failed: (keyof JobServerReads | 'job' | 'lifecycleSnapshot')[];
      /** The address names the second of two jobs. */
      other?: boolean;
      employee?: boolean;
    };
  }
}

const OTHER_JOB = '9a000000-0000-4000-8000-000000000156';

function serverAnswer() {
  const { failed = [], other = false, employee = false } = window.uiContractOfficeJob ?? {};
  const readKey = other ? 'AUF-2026-156' : 'AUF-2026-155';
  if (failed.includes('job'))
    return { readKey, failure: <RegionLoadError title="Der Auftrag konnte nicht geladen werden" /> };
  const job: JobWithDetails = other
    ? { ...firstJob, id: OTHER_JOB, jobNumber: readKey, title: 'Pumpe tauschen' }
    : { ...firstJob, jobNumber: readKey };
  const name = other ? 'Zweiter' : 'Erster';
  const approved = approvedCustomerReport();
  const report = {
    ...approved,
    revisions: approved.revisions.map((entry) => ({ ...entry, title: `${name} Bericht` })),
  };
  window.uiContractWorkArtifacts.detail = report;
  const revision = report.revisions[0];
  const reads: JobServerReads = {
    instructionItems: instructionSteps
      .slice(0, 1)
      .map((step) => ({ ...step, jobId: job.id, content: `${name} Arbeitsschritt` })),
    initialArtifacts: revision ? [{ ...report, currentRevision: revision }] : [],
    documents: [contractDocument(`plan-${name}`, `${name} Plan.pdf`)],
    materialLines: [
      {
        ...takenContractLine,
        jobId: job.id,
        itemName: `${name} Heizkörper`,
        status: 'planned',
        takenQuantity: 0,
      },
    ],
    inventoryItems: [materialContractItem],
    inventoryLocations: [materialContractLocation],
    members: [{ userId: firstJob.createdBy, firstName: 'Alex', lastName: 'Muster', role: 'employee' }],
  };
  for (const read of failed) {
    if (read === 'workLeadPanel') reads[read] = 'failed';
    else if (read !== 'job' && read !== 'lifecycleSnapshot') reads[read] = null;
  }
  const { snapshot } = window.uiContractLifecycle;
  return {
    readKey,
    job,
    ...reads,
    isAdminOrManager: !employee,
    currentUserId: firstJob.createdBy,
    lifecycleSnapshot: failed.includes('lifecycleSnapshot') ? null : { ...snapshot, targetId: job.id },
    handoverWorkspace: 'not_reviewer' as const,
    requestEntries: [],
  };
}

export function OfficeJobPageFixture(): React.JSX.Element {
  const [answer, setAnswer] = useState(() => serverAnswer());
  useEffect(() => {
    const refresh = () => setAnswer(serverAnswer());
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <OrganizationProvider
          initialMemberships={[]}
          initialActiveOrgId={null}
          initialActiveOrgCookieNeedsSync={false}
        >
          <RealtimeProvider>
            <OfficeJobPage {...answer} />
          </RealtimeProvider>
        </OrganizationProvider>
      </main>
    </BannerProvider>
  );
}
