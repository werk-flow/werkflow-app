import { AiSettings } from '@/components/settings/ai-settings-card';
import { BannerProvider } from '@/components/ui/banner';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readAiSwitch = () => structuredClone(window.uiContractAiSwitch);

function AiSettingsHost(): React.JSX.Element {
  const state = useRouteProps(readAiSwitch);
  return (
    <BannerProvider>
      <AiSettings organizationId="00000000-0000-4000-8000-0000000000a1" state={state} />
    </BannerProvider>
  );
}

mountFixture(
  <ContractPage>
    <AiSettingsHost />
  </ContractPage>,
);
