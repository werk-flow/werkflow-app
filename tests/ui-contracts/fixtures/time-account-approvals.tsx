import { PendingTimeAccountAdjustments } from '@/components/zeiterfassung/time-account-settings-sections';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readPendingAdjustments = () => structuredClone(window.uiContractPendingAdjustments);

function TimeAccountApprovalsHost(): React.JSX.Element {
  return <PendingTimeAccountAdjustments pendingAdjustments={useRouteProps(readPendingAdjustments)} />;
}

mountFixture(
  <ContractPage>
    <TimeAccountApprovalsHost />
  </ContractPage>,
);
