import { useClientRelationSections } from '@/components/kunden/client-relation-sections';
import { clientRelationContractId } from '../client-relation-boundaries';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readClientRelations = () =>
  window.uiContractClientRelationsReadFails ? null : structuredClone(window.uiContractClientRelations);

// Not cloned: a read that returns the same roles keeps their identity, as a
// refresh with unchanged server props does.
const readClientSiteRoles = () => window.uiContractClientSiteRoles;

function ClientRelationsHost(): React.JSX.Element {
  const relations = useRouteProps(readClientRelations);
  const siteRoles = useRouteProps(readClientSiteRoles);
  const sections = useClientRelationSections({
    clientId: clientRelationContractId,
    clientAddress: null,
    relations,
    siteRoles,
    equipment: [],
    equipmentLoadFailed: false,
    doNotContact: null,
    onRequestContact: () => undefined,
    isCheckingContact: () => false,
  });
  return (
    <div className="grid gap-6">
      {sections.contacts}
      {sections.sites}
      {sections.dialogs}
    </div>
  );
}

mountFixture(
  <ContractPage>
    <ClientRelationsHost />
  </ContractPage>,
);
