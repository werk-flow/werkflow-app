import { useState } from 'react';

import { EditJobDialog } from '@/components/auftraege/forms/edit-job-dialog';
import { JobDetailOverview } from '@/components/auftraege/job-detail/job-detail-overview';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { JobDetailHeader } from '@/components/auftraege/job-detail/job-detail-header';
import { BannerProvider } from '@/components/ui/banner';
import type { JobWithDetails } from '@/lib/jobs/types';

declare global {
  interface Window {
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

/** The job page's header with its actions menu, and the edit dialog its „Bearbeiten“ opens. */
export function EditJobContractFixture(): React.JSX.Element {
  const [editOpen, setEditOpen] = useState(false);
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
