// The project page with its real regions and pickers. The spec fails reads of the page, and a route
// refresh, from a region's own retry too, renders the page again with what the server then answers.
import { useEffect, useState } from 'react';

import {
  JobChargingBasisSection,
  JobOrdersSection,
} from '@/components/auftraege/job-detail/job-order-sections';
import { JOB_BACK } from '@/components/auftraege/job-detail/job-record-labels';
import { OfficeProjectPage } from '@/components/auftraege/project-detail/office-project-loader';
import { ProjectDetailContent } from '@/components/auftraege/project-detail/project-detail-content';
import { ProjectRecordLoading } from '@/components/auftraege/project-detail/project-record-loading';
import type { ProjectServerReads } from '@/components/auftraege/project-detail/use-project-reads';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { BannerProvider } from '@/components/ui/banner';
import { ActiveJobsContext } from '@/hooks/use-active-jobs';
import type { Job, Project } from '@/lib/jobs/types';
import { extraOfferWork } from '@/lib/orders/extra-types';
import { initialParties } from './billing-parties-service-boundaries';
import { contractDocument } from './document-upload-boundaries';
import { customerContractRow } from './customer-boundaries';
import { job as exampleJob } from './example-job';
import { instructionSteps } from './instruction-service-boundaries';
import './lifecycle-boundaries';
import { materialContractItem, materialContractLocation } from './material-boundaries';
import {
  exampleHandover,
  projectChargingBasis,
  projectHistory,
  projectLead,
  projectMaterial,
  projectOrder,
} from './office-project-example';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { approvedCustomerReport } from './work-artifact-boundaries';

declare global {
  interface Window {
    uiContractOfficeProject?: {
      /** The reads that fail in the next answer; `project` fails the whole page. */
      failed: (
        | keyof ProjectServerReads
        | 'project'
        | 'lifecycleSnapshot'
        | 'location'
        | 'names'
        | 'originRequest'
        | 'handoverWorkspace'
      )[];
      /** The address names the second of two projects. */
      other?: boolean;
      employee?: boolean;
      cancelled?: boolean;
      /** The work is done: the office person reviews its Übergabe, or has released it. */
      handover?: 'draft' | 'released';
      /** The customer has this number and the contact none, so „Anrufen“ dials the customer. */
      customerPhone?: string;
      /** Names as long as customers and offices write them. */
      long?: boolean;
      /** A new project: no job, file, report, step or material yet. */
      empty?: boolean;
      loading?: boolean;
    };
  }
}

const LONG =
  'Erneuerung der Heizzentrale mit Warmwasserbereitung und Donaudampfschifffahrtsverwaltungsgebäude';

/** Someone works on the second job right now. */
const running = { activeJobIds: new Set(['job-2']), activeProjectIds: new Set<string>(), isLoading: false };

/** The frame the office's route shows when the project's own read failed. */
const projectFailure = (
  <RecordPageFrame
    variant="standard"
    back={JOB_BACK}
    number="Projekt"
    fallback=""
    state={{ kind: 'failed', message: 'Das Projekt konnte nicht geladen werden' }}
  />
);

function projectJobs(project: Project, long: boolean, done: boolean): Job[] {
  const job = { ...exampleJob, projectId: project.id, title: long ? LONG : exampleJob.title };
  const jobs: Job[] = [
    {
      ...job,
      id: 'job-1',
      jobNumber: 'AUF-2026-201',
      executionState: 'execution_complete',
      status: 'fertig',
      plannedDate: '2027-01-15',
      plannedTime: '08:30:00',
    },
    {
      ...job,
      id: 'job-2',
      jobNumber: 'AUF-2026-202',
      executionState: 'in_progress',
      status: 'in_bearbeitung',
      plannedDate: '2027-01-18',
    },
    { ...job, id: 'job-3', jobNumber: 'AUF-2026-203' },
  ];
  return done
    ? jobs.map((one) => ({ ...one, executionState: 'execution_complete', status: 'fertig' }))
    : jobs;
}

/** The accepted offer, and the basis that was agreed before it. */
function scopeSections(projectId: string, customer: string, title: string) {
  const order = projectOrder(projectId, customer, title);
  return (
    <>
      <JobOrdersSection
        key={`orders:${projectId}`}
        orders={[order]}
        extras={null}
        skontoTerms={null}
        offerWork={extraOfferWork({ ordered: true, versions: null, customer: true })}
      />
      <JobChargingBasisSection
        key={`basis:${projectId}`}
        target={order.work}
        bases={{ versions: [projectChargingBasis(customer)] }}
        order="present"
      />
    </>
  );
}

function serverAnswer() {
  const {
    failed = [],
    other = false,
    cancelled = false,
    handover,
    customerPhone,
    long = false,
    empty = false,
  } = window.uiContractOfficeProject ?? {};
  const name = other ? 'Zweiter' : 'Erster';
  const client = {
    ...customerContractRow(long ? LONG : 'Familie Beispiel'),
    phone: customerPhone ?? '030 000000',
  };
  const doneState = handover === 'released' ? 'handed_over' : handover && 'execution_complete';
  const project: Project = {
    id: other ? 'other-project' : 'project',
    organizationId: exampleJob.organizationId,
    clientId: client.id,
    projectNumber: other ? 'PRO-2026-008' : 'PRO-2026-007',
    name: long ? LONG : other ? 'Lüftung Süd' : 'Heizzentrale Nord',
    description: null,
    statusOverride: null,
    executionStateOverride: cancelled ? 'cancelled' : (doneState ?? null),
    executionOverrideReason: null,
    executionVersion: 1,
    siteId: 'site',
    contactId: 'contact',
    plannedStartDate: '2027-01-15',
    plannedEndDate: '2027-02-22',
    createdBy: exampleJob.createdBy,
    createdAt: exampleJob.createdAt,
    updatedAt: exampleJob.updatedAt,
  };
  const readKey = `org-a/user/${project.projectNumber}`;
  if (failed.includes('project')) return { readKey, failure: projectFailure };
  const files = (owner: string) =>
    ['Plan.pdf', 'Kessel.png', 'Pumpe.png'].map((file) =>
      contractDocument(`${owner}-${file}`, `${owner} ${file}`),
    );
  const approved = approvedCustomerReport();
  const report = {
    ...approved,
    revisions: approved.revisions.map((entry) => ({ ...entry, title: `${name} Bericht` })),
  };
  // The page's sections read these after it opens.
  window.uiContractWorkArtifacts.detail = report;
  window.uiContractBillingParties = {
    hasClient: true,
    versions: [{ ...initialParties, auftraggeber: client, recipient: client }],
    site: null,
    accessContacts: [],
  };
  const revision = report.revisions[0];
  const reads: Omit<ProjectServerReads, 'workLeadPanel'> = {
    instructionItems: instructionSteps
      .slice(0, 1)
      .map((step) => ({ ...step, content: `${name} Arbeitsschritt` })),
    initialArtifacts: revision ? [{ ...report, currentRevision: revision }] : [],
    documents: files(name),
    jobDocumentGroups: ['201', '202'].map((number, index) => ({
      jobId: `job-${index + 1}`,
      jobNumber: `AUF-2026-${number}`,
      jobTitle: exampleJob.title,
      documents: files(`Auftrag ${number}`),
    })),
    materialSummary: projectMaterial(`${name} Heizkörper`),
    inventoryItems: [materialContractItem],
    inventoryLocations: [materialContractLocation],
    members: [{ userId: exampleJob.createdBy, firstName: 'Alex', lastName: 'Muster', role: 'employee' }],
  };
  if (empty)
    Object.assign(reads, {
      instructionItems: [],
      initialArtifacts: [],
      documents: [],
      jobDocumentGroups: [],
      materialSummary: { directLines: [], jobGroups: [], totals: [] },
    });
  for (const read of failed) if (read in reads) Object.assign(reads, { [read]: null });
  const site = {
    id: 'site',
    street: 'Musterweg 1',
    postalCode: '10115',
    city: 'Berlin',
    name: 'Werkhalle Nord',
    accessNotes: 'Schlüssel beim Hausmeister',
  };
  const contact = {
    id: 'contact',
    name: long ? LONG : 'Robin Beispiel',
    role: 'Hausverwaltung',
    phone: customerPhone ? null : '030 000001',
  };
  // The page and the card's own read answer from one Arbeitsstand, so a spec changes it for both.
  const lifecycle = window.uiContractLifecycle;
  if (lifecycle.snapshot.targetId !== project.id)
    lifecycle.snapshot = {
      ...lifecycle.snapshot,
      targetType: 'project',
      targetId: project.id,
      isLegacy: !cancelled && !handover,
      executionState: cancelled ? 'cancelled' : (doneState ?? (empty ? 'not_started' : 'in_progress')),
      history: empty ? [] : projectHistory(project.id, cancelled),
      // Two jobs are still open, which the busiest example names before it may be completed.
      gates: { ...lifecycle.snapshot.gates, incompleteProjectChildren: long ? 2 : 0 },
    };
  const page = {
    project,
    client,
    jobs: empty ? [] : projectJobs(project, long, !!handover),
    derivedStatus: { statusByJobs: 'in_bearbeitung', progress: 40, trafficLight: 'green' } as const,
    currentUserId: exampleJob.createdBy,
    ...reads,
    lifecycleSnapshot: failed.includes('lifecycleSnapshot') ? null : { ...lifecycle.snapshot },
    handoverWorkspace: failed.includes('handoverWorkspace')
      ? null
      : handover
        ? exampleHandover(
            {
              targetType: 'project',
              targetId: project.id,
              number: project.projectNumber,
              title: project.name,
            },
            handover,
          )
        : ('not_reviewer' as const),
  };
  const office = {
    originRequest: failed.includes('originRequest')
      ? ('failed' as const)
      : empty
        ? null
        : { id: 'request', number: 'AN-2026-042', summary: 'Heizung erneuern' },
    scopeSection: empty ? null : scopeSections(project.id, client.name, project.name),
    officeFacts: {
      location: failed.includes('location') ? null : { site, contact },
      names: failed.includes('names') ? null : { 'job-1': ['Alex Muster', 'Team Nord'] },
    },
    workLeadPanel: failed.includes('workLeadPanel')
      ? ('failed' as const)
      : empty
        ? { current: null, history: [] }
        : projectLead(long ? LONG : 'Alex Muster'),
  };
  return { readKey, page, office };
}

function ProjectPage({ answer }: { answer: ReturnType<typeof serverAnswer> }) {
  if (window.uiContractOfficeProject?.loading) return <ProjectRecordLoading />;
  const employee = !!window.uiContractOfficeProject?.employee;
  if ('failure' in answer)
    return employee ? (
      answer.failure
    ) : (
      <OfficeProjectPage readKey={answer.readKey} failure={answer.failure} />
    );
  const { readKey, page, office } = answer;
  const { officeFacts, originRequest, ...regions } = office;
  if (!employee)
    return (
      <OfficeProjectPage
        content={{ ...page, ...regions }}
        readKey={readKey}
        officeFacts={officeFacts}
        originRequest={originRequest}
      />
    );
  // The server gives an employee only their own jobs with their files, and neither the team nor the material.
  return (
    <ProjectDetailContent
      content={{
        ...page,
        jobs: page.jobs.slice(1),
        jobDocumentGroups: page.jobDocumentGroups?.slice(1) ?? null,
        members: [],
        materialSummary: null,
        scopeSection: null,
      }}
      ledOverview={null}
    />
  );
}

export function OfficeProjectPageFixture(): React.JSX.Element {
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
            <ActiveJobsContext value={running}>
              <ProjectPage answer={answer} />
            </ActiveJobsContext>
          </RealtimeProvider>
        </OrganizationProvider>
      </main>
    </BannerProvider>
  );
}
