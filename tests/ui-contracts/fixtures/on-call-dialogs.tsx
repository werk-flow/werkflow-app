import { OnCallDialogsHost } from '../on-call-boundaries';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <OnCallDialogsHost />
  </ContractPage>,
);
