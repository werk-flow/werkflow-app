import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';
import { NO_RECORDED_VISIT } from '@/lib/work-artifacts/types';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

// A worker's job work pack with the visit window the page read from today's time records.
mountFixture(
  <ContractPage>
    <WorkArtifactsSection
      targetType="job"
      targetId="00000000-0000-4000-8000-000000000151"
      initialArtifacts={[]}
      isManager={false}
      currentUserId="contract-worker"
      documents={[]}
      recordedVisit={window.uiContractRecordedVisit ?? NO_RECORDED_VISIT}
    />
  </ContractPage>,
);
