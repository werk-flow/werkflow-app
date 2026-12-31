import { longOwnQualifications } from '../qualification-fixture';
import { OwnQualificationHost } from '../own-qualification-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <OwnQualificationHost profile={longOwnQualifications()} />
  </ContractPage>,
);
