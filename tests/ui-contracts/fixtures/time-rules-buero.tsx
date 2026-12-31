import { RulesHost } from '../time-rules-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <RulesHost isAdmin={false} />
  </ContractPage>,
);
