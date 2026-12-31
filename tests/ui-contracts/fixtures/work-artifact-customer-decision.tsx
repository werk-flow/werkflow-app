import { useState } from 'react';
import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';
import { NO_RECORDED_VISIT } from '@/lib/work-artifacts/types';
import { approvedCustomerReport, CONTRACT_REPORT } from '../work-artifact-boundaries';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

/**
 * A job's approved, customer-facing Arbeitsbericht as the assigned field worker
 * opens it, or as an Admin who reviews when the spec sets the viewer.
 */
function CustomerDecisionHost(): React.JSX.Element {
  const [report] = useState(() => {
    const detail = window.uiContractWorkArtifacts.detail ?? approvedCustomerReport();
    window.uiContractWorkArtifacts.detail = detail;
    return detail;
  });
  const revision = report.revisions[0];
  const manager = window.uiContractWorkArtifactViewer === 'admin';
  return (
    <WorkArtifactsSection
      targetType="job"
      targetId={CONTRACT_REPORT.jobId}
      initialArtifacts={revision ? [{ ...report, currentRevision: revision }] : []}
      isManager={manager}
      currentUserId={manager ? 'contract-admin' : 'contract-worker'}
      documents={[]}
      recordedVisit={NO_RECORDED_VISIT}
    />
  );
}

mountFixture(
  <ContractPage>
    <CustomerDecisionHost />
  </ContractPage>,
);
