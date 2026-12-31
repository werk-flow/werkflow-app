import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { PendingApprovals } from '@/components/zeiterfassung/pending-approvals';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

// The live list with Realtime: the spec emits through the fake channel (calendar-service-boundaries.tsx).
mountFixture(
  <ContractPage>
    <OpenDialogProvider>
      <RealtimeProvider>
        <PendingApprovals
          organizationId="contract-organization"
          isAdmin={false}
          currentUserRole="buero"
          currentUserId="contract-office"
        />
      </RealtimeProvider>
    </OpenDialogProvider>
  </ContractPage>,
);
