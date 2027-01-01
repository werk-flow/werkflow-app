import { useEffect, useState } from 'react';

import { EditJobDialog } from '@/components/auftraege/forms/edit-job-dialog';
import { JobDetailOverview } from '@/components/auftraege/job-detail/job-detail-overview';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { JobDetailHeader } from '@/components/auftraege/job-detail/job-detail-header';
import { BannerProvider } from '@/components/ui/banner';
import type { JobWithDetails } from '@/lib/jobs/types';
import { job } from './example-job';

declare global {
  interface Window {
    uiContractVisit?: Pick<JobWithDetails, 'plannedDate' | 'scheduledVisitCount'>;
    uiContractSavedRelations?: boolean;
    uiContractRelationsFailure?: boolean;
    uiContractHoldRelations?: boolean;
    uiContractReleaseRelations?: () => void;
  }
}

/**
 * The job page's header with its actions menu, and the edit dialog its „Bearbeiten“ opens.
 * A route refresh brings a colleague's title and priority.
 */
export function EditJobContractFixture(): React.JSX.Element {
  const [editOpen, setEditOpen] = useState(false);
  const [savedJob, setSavedJob] = useState(job);
  useEffect(() => {
    const refresh = () => setSavedJob({ ...job, title: 'Heizkörper tauschen', priority: 'hoch' });
    window.addEventListener('ui-contract:route-refresh', refresh);
    return () => window.removeEventListener('ui-contract:route-refresh', refresh);
  }, []);
  const shownJob = window.uiContractSavedRelations
    ? {
        ...savedJob,
        clientId: '94000000-0000-4000-8000-000000000001',
        siteId: '94000000-0000-4000-8000-000000000020',
        contactId: '94000000-0000-4000-8000-000000000030',
        location: 'Lindenstraße 5, 10115 Berlin',
      }
    : savedJob;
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
