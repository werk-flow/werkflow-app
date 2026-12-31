import { ContractPage } from '../contract-page';
import { hydrateListOnChange } from '../hydration-boundaries';
import { mountHydration } from '../mount-fixture';
import { RequestListHost } from '../request-list-fixture';

mountHydration((root) =>
  hydrateListOnChange(
    root,
    'Anfragen sind bedienbar',
    <ContractPage>
      <RequestListHost />
    </ContractPage>,
  ),
);
