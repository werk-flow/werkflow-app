import { RequestListHost } from '../request-list-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <RequestListHost />
  </ContractPage>,
);
