import { PeriodRecordFixture } from '../time-period-record-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <PeriodRecordFixture name="period-record-open-approver" />
  </ContractPage>,
);
