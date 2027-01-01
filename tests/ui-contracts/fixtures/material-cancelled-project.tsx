import { MaterialPlanHost } from '../material-plan-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <MaterialPlanHost cancelledProject />
  </ContractPage>,
);
