import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { useEffect, useState } from 'react';

import { JobRecord } from '@/components/auftraege/job-detail/job-record';
import { JobRecordLoading } from '@/components/auftraege/job-detail/job-record-loading';
import { JobProjectFact, JobRelations } from '@/components/auftraege/job-detail/job-record-facts';
import { useJobDetailDialogVisibility } from '@/components/auftraege/job-detail/job-detail-content-dialogs';
import { EditJobDialog } from '@/components/auftraege/forms/edit-job-dialog';
import { JobDetailOverview } from '@/components/auftraege/job-detail/job-detail-overview';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { JobDetailHeader } from '@/components/auftraege/job-detail/job-detail-header';
import { BannerProvider } from '@/components/ui/banner';
import type { JobWithDetails } from '@/lib/jobs/types';

declare global {
  interface Window {
    uiContractJobReadFailed?: boolean;
    uiContractJobMaterialReadiness?: Window['uiContractLifecycle']['snapshot']['readiness'];
    uiContractJobRecord?: 'loading' | 'ready';
    uiContractVisit?: Pick<JobWithDetails, 'plannedDate' | 'scheduledVisitCount'>;
    uiContractSavedRelations?: boolean;
    uiContractRelationsFailure?: boolean;
    uiContractHoldRelations?: boolean;
    uiContractReleaseRelations?: () => void;
  }
}

export const job: JobWithDetails = {
  id: '9a000000-0000-4000-8000-000000000155',
  organizationId: '9a000000-0000-4000-8000-0000000000a1',
  projectId: null,
  clientId: null,
  jobNumber: 'AUF-2026-155',
  title: 'Heizkörper entlüften',
  description: null,
  status: 'nicht_bearbeitet',
  executionState: 'not_started',
  executionVersion: 1,
  priority: 'mittel',
  plannedDate: null,
  plannedTime: null,
  estimatedDurationMinutes: null,
  plannedWorkingMinutes: null,
  actualCompletionDate: null,
  location: null,
  siteId: null,
  contactId: null,
  createdBy: '9a000000-0000-4000-8000-000000000001',
  createdAt: '2026-11-01T08:00:00.000Z',
  updatedAt: '2026-11-01T08:00:00.000Z',
  assignments: [],
  client: null,
  project: null,
};

type OfficeFixtureProps = { client: NonNullable<JobWithDetails['client']> };

/** The job page's header with its actions menu, and the edit dialog its „Bearbeiten“ opens. */
export function EditJobContractFixture({ client }: OfficeFixtureProps): React.JSX.Element {
  const [editOpen, setEditOpen] = useState(false);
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
              {window.uiContractJobRecord === 'loading' ? (
                <JobRecordLoading />
              ) : (
                <OfficeRecordFixture client={client} />
              )}
            </RealtimeProvider>
          </OrganizationProvider>
        </main>
      </BannerProvider>
    );
  const shownJob = window.uiContractSavedRelations
    ? {
        ...job,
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
          displayTitle={job.title}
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
            </RealtimeProvider>
          </OrganizationProvider>
        )}
        <EditJobDialog
          job={shownJob}
          open={editOpen}
          onOpenChange={setEditOpen}
          selectedClient={shownJob.clientId ? { id: shownJob.clientId, name: 'WEG Lindenstraße 5' } : null}
          members={[]}
          knownProject={undefined}
        />
      </main>
    </BannerProvider>
  );
}

function OfficeRecordFixture({ client }: OfficeFixtureProps) {
  const dialogs = useJobDetailDialogVisibility();
  const [failed, setFailed] = useState(!!window.uiContractJobReadFailed);
  const [materialReadiness, setMaterialReadiness] = useState(window.uiContractJobMaterialReadiness);
  useEffect(() => {
    const refresh = () => {
      setFailed(!!window.uiContractJobReadFailed);
      setMaterialReadiness(window.uiContractJobMaterialReadiness);
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  const work: JobWithDetails = {
    ...job,
    ...(window.uiContractLifecycle.snapshot.isLegacy && { status: 'fertig', executionState: null }),
    client,
    clientId: client.id,
    location: 'Musterweg 1, 10115 Berlin',
    plannedDate: '2027-01-15',
    plannedTime: '08:30',
    scheduledVisitCount: 1,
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
  const empty = <></>;
  const snapshot = window.uiContractLifecycle.snapshot;
  const route = materialReadiness === undefined ? snapshot : { ...snapshot, readiness: materialReadiness };
  return (
    <JobDetailOverview
      liveJob={work}
      displayTitle={job.title}
      parentProject={undefined}
      editing={dialogs.showEditDialog}
      openEditDialog={() => dialogs.handleEditDialogOpenChange(true)}
      isAdminOrManager
      pageStale={false}
      lifecycleSnapshot={failed ? null : route}
      handoverWorkspace="not_reviewer"
      originRequest={undefined}
      requestEntries={[]}
      record={(live) => (
        <JobRecord
          {...live}
          job={work}
          title={work.title}
          active={false}
          dialogs={dialogs}
          kiPanel={null}
          parts={{
            client: <JobRelations job={work} onClient={() => dialogs.setShowClientDialog(true)} />,
            project: <JobProjectFact project={null} onProject={() => dialogs.setShowProjectDialog(true)} />,
            details: empty,
            lead: null,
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
  );
}
