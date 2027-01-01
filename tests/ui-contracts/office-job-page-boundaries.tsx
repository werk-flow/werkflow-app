// The office job page with its real regions and pickers. The spec fails reads of the page and a route
// refresh, from a region's own retry too, renders the page again with what the server then answers.
import { useEffect, useState } from 'react';

import { OfficeJobPage } from '@/components/auftraege/job-detail/job-detail-content-loader';
import {
  JobChargingBasisSection,
  JobOrdersSection,
} from '@/components/auftraege/job-detail/job-order-sections';
import type { JobServerReads } from '@/components/auftraege/job-detail/use-job-reads';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { composeReadiness } from '@/lib/dispatch/readiness';
import type { JobWithDetails } from '@/lib/jobs/types';
import { extraOfferWork, type OfficeOrderExtra } from '@/lib/orders/extra-types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { contractDocument } from './document-upload-boundaries';
import { job as firstJob } from './example-job';
import { projectOrder } from './office-project-example';
import { instructionSteps } from './instruction-service-boundaries';
import './lifecycle-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { materialContractItem, materialContractLocation, takenContractLine } from './material-boundaries';
import { approvedCustomerReport } from './work-artifact-boundaries';

declare global {
  interface Window {
    uiContractOfficeJob?: {
      /** The reads that fail in the next answer; `job` fails the whole page. */
      failed: (keyof JobServerReads | 'job' | 'lifecycleSnapshot' | 'orders')[];
      /** The report has a newer version, which no Realtime event announced. */
      revised?: boolean;
      /** The address names the second of two jobs. */
      other?: boolean;
      employee?: boolean;
      reportedExtra?: boolean;
    };
  }
}

const OTHER_JOB = '9a000000-0000-4000-8000-000000000156';

/** The page reads the material lines once for its rows and for this check, so both fail together. */
function withMaterialUnread(readiness: WorkLifecycleSnapshot['readiness']) {
  const unread = composeReadiness({
    planning: { state: 'no_visit' },
    site: { known: false, reason: 'missing' },
    travelNotes: [],
    material: { state: 'unknown' },
  }).dimensions.find(({ key }) => key === 'material');
  if (!readiness || !unread) return readiness;
  return {
    ...readiness,
    dimensions: readiness.dimensions.map((check) => (check.key === 'material' ? unread : check)),
  };
}

const unpriced: OfficeOrderExtra = {
  id: '95500000-0000-4000-8000-000000000901',
  artifactId: '95500000-0000-4000-8000-000000000902',
  version: 1,
  leadState: 'reported',
  decision: 'open',
  priceStatus: 'unpriced',
  amountCents: null,
  createdAt: '2026-12-02T08:00:00Z',
  revisionNumber: 1,
  title: 'Ventil',
  changeDescription: 'Ventil tauschen',
  requestedBy: 'Erika Muster',
  authorizationState: 'requested',
  authorizedBy: null,
  authorizationChannel: null,
  authorizedOn: null,
  priceBasis: null,
  scheduleImpact: null,
  events: [],
  offers: [],
};

function orderSections(jobId: string, failed: boolean, ordered: boolean) {
  const work = { targetType: 'job', targetId: jobId } as const;
  const orders = ordered ? [{ ...projectOrder(jobId, 'Erika Muster', 'Montage'), work }] : [];
  const extras = ordered ? { work, ordered, items: [unpriced] } : null;
  return (
    <>
      <JobOrdersSection
        key={`orders:${jobId}`}
        orders={failed ? 'failed' : orders}
        extras={failed ? 'failed' : extras}
        skontoTerms={null}
        offerWork={extraOfferWork({ ordered, versions: null, customer: null })}
      />
      <JobChargingBasisSection
        key={`basis:${jobId}`}
        target={{ targetType: 'job', targetId: jobId }}
        bases={failed ? 'failed' : { versions: [] }}
        order={ordered ? 'present' : 'project'}
      />
    </>
  );
}

function serverAnswer() {
  const {
    failed = [],
    other = false,
    employee = false,
    revised = false,
    reportedExtra = false,
  } = window.uiContractOfficeJob ?? {};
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
    version: approved.version + Number(revised),
    revisions: approved.revisions.map((entry) => ({
      ...entry,
      title: revised ? `${name} Bericht, geändert` : `${name} Bericht`,
    })),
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
    else if (read !== 'job' && read !== 'lifecycleSnapshot' && read !== 'orders') reads[read] = null;
  }
  const { snapshot } = window.uiContractLifecycle;
  return {
    readKey,
    job,
    ...reads,
    isAdminOrManager: !employee,
    currentUserId: firstJob.createdBy,
    lifecycleSnapshot: failed.includes('lifecycleSnapshot')
      ? null
      : {
          ...snapshot,
          targetId: job.id,
          readiness: failed.includes('materialLines')
            ? withMaterialUnread(snapshot.readiness)
            : snapshot.readiness,
        },
    ordersSection: orderSections(job.id, failed.includes('orders'), reportedExtra),
    waitingIdsBaskets: reportedExtra ? [{ id: 'basket', supplierName: 'Rohrhandel Weserland' }] : [],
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
