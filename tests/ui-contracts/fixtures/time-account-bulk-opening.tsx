import { TimeAccountBulkOpeningHost } from '../time-account-bulk-opening-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <TimeAccountBulkOpeningHost empty={false} />
  </ContractPage>,
);
