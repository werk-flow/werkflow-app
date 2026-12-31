import { TimeOverviewFixture } from '../time-overview-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <TimeOverviewFixture />
  </ContractPage>,
);
