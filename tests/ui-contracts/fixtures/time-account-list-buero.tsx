import { TimeAccountListHost } from '../time-account-list-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <TimeAccountListHost isAdmin={false} />
  </ContractPage>,
);
