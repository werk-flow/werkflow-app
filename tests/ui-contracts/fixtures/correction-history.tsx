import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <TimeCorrectionRequests organizationId="contract-organization" mode="history" />
  </ContractPage>,
);
