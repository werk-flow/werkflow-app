import { materialContractItem, materialContractReplacement } from '../material-boundaries';
import { MaterialPlanHost } from '../material-plan-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const items = [materialContractItem, materialContractReplacement];

mountFixture(
  <ContractPage>
    <MaterialPlanHost items={items} />
  </ContractPage>,
);
