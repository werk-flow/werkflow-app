import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { useEffect, useState } from 'react';

import { JobRecord } from '@/components/auftraege/job-detail/job-record';
import { JobRouteRetry } from '@/components/auftraege/job-detail/job-route-retry';
import {
  JobDetailRefreshGate,
  useJobDetailRefreshHolds,
} from '@/components/auftraege/job-detail/use-job-detail-refresh-gate';
import { JobRecordLoading } from '@/components/auftraege/job-detail/job-record-loading';
import { ProjectRecordLoading } from '@/components/auftraege/project-detail/project-record-loading';
import { RecordLoadingFrame } from '@/components/shared/record-loading-frame';
import {
  JobProjectFact,
  JobRelations,
  ProjectLeadFact,
} from '@/components/auftraege/job-detail/job-record-facts';
import { useJobDetailDialogVisibility } from '@/components/auftraege/job-detail/job-detail-content-dialogs';
import { EditJobDialog } from '@/components/auftraege/forms/edit-job-dialog';
import { JobDetailOverview } from '@/components/auftraege/job-detail/job-detail-overview';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { JobDetailHeader } from '@/components/auftraege/job-detail/job-detail-header';
import { BannerProvider } from '@/components/ui/banner';
import type { JobWithDetails } from '@/lib/jobs/types';
import { customerContractRow } from './customer-boundaries';
import { job } from './example-job';
import { firstOpenWorkspace } from './example-handover';

declare global {
  interface Window {
    uiContractJobReadFailed?: boolean;
    uiContractJobMaterialReadiness?: Window['uiContractLifecycle']['snapshot']['readiness'];
    uiContractJobRecord?:
      | 'frame'
      | 'project-frame'
      | 'office-project-frame'
      | 'office-project-loading'
      | 'loading'
      | 'ready'
      | 'project'
      | 'project-loading'
      | 'project-failed';
    uiContractVisit?: Pick<JobWithDetails, 'plannedDate' | 'scheduledVisitCount'>;
    uiContractSavedRelations?: boolean;
    /** How often the dialog handed a saved job to the page. */
    uiContractJobsHandedOver?: number;
    uiContractRelationsFailure?: boolean;
    uiContractHoldRelations?: boolean;
    uiContractReleaseRelations?: () => void;
  }
}

/**
 * The job page's header with its actions menu, and the edit dialog its „Bearbeiten“ opens.
 * With saved relations, a route refresh brings a colleague's title and priority.
 */
export function EditJobContractFixture(): React.JSX.Element {
  const [editOpen, setEditOpen] = useState(false);
  const [savedJob, setSavedJob] = useState(job);
  useEffect(() => {
    const refresh = () => setSavedJob({ ...job, title: 'Heizkörper tauschen', priority: 'hoch' });
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (window.uiContractJobRecord)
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
              {window.uiContractJobRecord === 'frame' ? (
                <RecordLoadingFrame />
              ) : window.uiContractJobRecord === 'project-frame' ? (
                <RecordLoadingFrame record="project-job" />
              ) : window.uiContractJobRecord === 'office-project-frame' ? (
                <RecordLoadingFrame record="project" />
              ) : window.uiContractJobRecord === 'office-project-loading' ? (
                <ProjectRecordLoading />
              ) : window.uiContractJobRecord.endsWith('loading') ? (
                <JobRecordLoading nested={window.uiContractJobRecord === 'project-loading'} />
              ) : (
                <OfficeRecordFixture />
              )}
            </RealtimeProvider>
          </OrganizationProvider>
        </main>
      </BannerProvider>
    );
  const shownJob = window.uiContractSavedRelations
    ? {
        ...savedJob,
        clientId: '94000000-0000-4000-8000-000000000001',
        siteId: '94000000-0000-4000-8000-000000000020',
        contactId: '94000000-0000-4000-8000-000000000030',
        location: 'Lindenstraße 5, 10115 Berlin',
      }
    : job;
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <JobDetailHeader
          liveJob={shownJob}
          projectInfo={null}
          displayTitle={shownJob.title}
          isJobActive={false}
          isAdminOrManager
          showEditDialog={editOpen}
          handleEditDialogOpenChange={setEditOpen}
          setShowDeleteDialog={() => undefined}
        />
        {window.uiContractVisit && (
          <OrganizationProvider
            initialMemberships={[]}
            initialActiveOrgId={null}
            initialActiveOrgCookieNeedsSync={false}
          >
            <RealtimeProvider>
              <JobRouteRetry>
                <JobDetailOverview
                  liveJob={{ ...shownJob, ...window.uiContractVisit }}
                  displayTitle={job.title}
                  parentProject={undefined}
                  editing={editOpen}
                  openEditDialog={() => setEditOpen(true)}
                  isAdminOrManager
                  pageStale={false}
                  lifecycleSnapshot={window.uiContractLifecycle.snapshot}
                  handoverWorkspace="not_reviewer"
                  originRequest={undefined}
                  requestEntries={[]}
                />
              </JobRouteRetry>
            </RealtimeProvider>
          </OrganizationProvider>
        )}
        <EditJobDialog
          job={shownJob}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSuccess={() => {
            window.uiContractJobsHandedOver = (window.uiContractJobsHandedOver ?? 0) + 1;
          }}
          selectedClient={shownJob.clientId ? { id: shownJob.clientId, name: 'WEG Lindenstraße 5' } : null}
          members={[]}
          knownProject={undefined}
        />
      </main>
    </BannerProvider>
  );
}

const routeAnswer = () => ({
  failed: !!window.uiContractJobReadFailed,
  materialReadiness: window.uiContractJobMaterialReadiness,
});

function OfficeRecordFixture() {
  const dialogs = useJobDetailDialogVisibility();
  // Every route refresh renders the page again, also with an unchanged answer.
  const [{ failed, materialReadiness }, setAnswer] = useState(routeAnswer);
  useEffect(() => {
    const refresh = () => setAnswer(routeAnswer());
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  const parent = window.uiContractJobRecord?.startsWith('project')
    ? { id: 'contract-parent', projectNumber: 'PRO-2026-007', name: 'Heizzentrale Nord' }
    : undefined;
  const client = { ...customerContractRow('Familie Beispiel'), phone: '030 000000' };
  const work: JobWithDetails = {
    ...job,
    project: parent ?? null,
    projectId: parent?.id ?? null,
    ...(window.uiContractLifecycle.snapshot.isLegacy && { status: 'fertig', executionState: null }),
    client,
    clientId: client.id,
    location: 'Musterweg 1, 10115 Berlin',
    plannedDate: '2027-01-15',
    plannedTime: '08:30',
    scheduledVisitCount: parent ? 2 : 1,
    ...window.uiContractVisit,
    assignments: [
      {
        id: 'one',
        jobId: job.id,
        userId: job.createdBy,
        assignedBy: job.createdBy,
        assignedAt: job.createdAt,
        firstName: 'Team',
        lastName: 'Nord',
        email: null,
        avatarPath: null,
      },
    ],
  };
  const refreshHolds = useJobDetailRefreshHolds();
  const empty = <></>;
  const snapshot = window.uiContractLifecycle.snapshot;
  const route = materialReadiness === undefined ? snapshot : { ...snapshot, readiness: materialReadiness };
  return (
    <JobRouteRetry>
      <JobDetailRefreshGate job={work} isAdminOrManager {...refreshHolds} />
      <JobDetailOverview
        liveJob={work}
        displayTitle={job.title}
        parentProject={parent}
        editing={dialogs.showEditDialog}
        openEditDialog={() => dialogs.handleEditDialogOpenChange(true)}
        isAdminOrManager
        pageStale={false}
        lifecycleSnapshot={failed ? null : route}
        handoverWorkspace={{ ...firstOpenWorkspace(false), executionState: 'not_started' }}
        originRequest={undefined}
        requestEntries={[]}
        record={(live) => (
          <JobRecord
            {...live}
            job={work}
            parentNumber={parent?.projectNumber}
            title={work.title}
            active={false}
            dialogs={dialogs}
            kiPanel={null}
            parts={{
              client: <JobRelations job={work} onClient={() => dialogs.setShowClientDialog(true)} />,
              project: (
                <JobProjectFact project={work.project} onProject={() => dialogs.setShowProjectDialog(true)} />
              ),
              details: empty,
              lead: parent ? (
                <ProjectLeadFact
                  projectId={parent.id}
                  lead={
                    failed || window.uiContractJobRecord === 'project-failed'
                      ? 'failed'
                      : { name: 'Alex Beispiel' }
                  }
                />
              ) : null,
              billing: empty,
              stock: empty,
              files: empty,
              dispatch: empty,
              team: empty,
              qualification: false,
              work: empty,
              time: empty,
              orders: null,
              template: false,
            }}
          />
        )}
      />
    </JobRouteRetry>
  );
}
