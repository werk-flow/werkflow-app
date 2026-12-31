import { PendingApprovals } from '@/components/zeiterfassung/pending-approvals';
import { PageBody } from '@/components/shared/page-shell';
import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

// The page scrolls inside its column, which anchors the selection's bar. On a bare body the bar
// moves out of view as soon as its menu locks the scroll.
mountFixture(
  <ContractPage>
    <div className="flex h-dvh flex-col">
      <PageBody>
        <PendingApprovals
          organizationId="contract-organization"
          isAdmin
          currentUserRole="admin"
          currentUserId="contract-admin"
        />
        <TimeCorrectionRequests organizationId="contract-organization" mode="approvals" />
      </PageBody>
    </div>
  </ContractPage>,
);
