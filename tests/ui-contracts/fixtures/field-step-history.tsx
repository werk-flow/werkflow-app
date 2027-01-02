import { useEffect, useState } from 'react';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { FieldLiveOverview } from '@/components/auftraege/work-pack/field-live-overview';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { FieldHistorySlot } from '@/components/shared/field-record-slots';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { ContractPage } from '../contract-page';
import { instructionSteps, stepsWith } from '../instruction-service-boundaries';
import { mountFixture } from '../mount-fixture';
import { ROUTE_REFRESH_EVENT } from '../route-refresh-event';

function FieldSteps() {
  const [history, setHistory] = useState<HTMLDivElement | null>(null);
  const [steps, setSteps] = useState(instructionSteps);
  useEffect(() => {
    // The server returns the saved tick at the same version, with the creator's current name.
    const refresh = () =>
      setSteps(
        stepsWith({
          'item-1': {
            isCompleted: true,
            completionVersion: 1,
            creator: { userId: 'user-1', firstName: 'Anne', lastName: 'Neu', email: null, avatarPath: null },
          },
        }),
      );
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  return (
    <FieldLiveOverview>
      <FieldHistorySlot.Provider value={history}>
        <JobInstructionItemsCard
          jobId="job-1"
          initialItems={steps}
          isAdminOrManager={false}
          currentUserActor={null}
        />
      </FieldHistorySlot.Provider>
      <div ref={setHistory} />
    </FieldLiveOverview>
  );
}

window.uiContractStepViewer = { orgId: 'org-1', userId: 'user-2' };
mountFixture(
  <ContractPage>
    <OpenDialogProvider>
      <RealtimeProvider>
        <FieldSteps />
      </RealtimeProvider>
    </OpenDialogProvider>
  </ContractPage>,
);
