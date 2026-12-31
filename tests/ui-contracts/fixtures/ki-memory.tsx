import { KiMemory } from '@/components/ki/ki-memory';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readMemory = () => (window.uiContractMemoryReadFails ? null : structuredClone(window.uiContractMemory));

function KiMemoryHost(): React.JSX.Element {
  const note = useRouteProps(readMemory);
  return <KiMemory organizationId="00000000-0000-4000-8000-0000000000a1" note={note} />;
}

mountFixture(
  <ContractPage>
    <KiMemoryHost />
  </ContractPage>,
);
