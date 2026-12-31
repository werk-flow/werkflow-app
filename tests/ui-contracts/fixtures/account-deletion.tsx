import { AccountDeletionCard } from '@/components/settings/account-deletion-card';
import { BannerProvider } from '@/components/ui/banner';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readAccountDeletion = () => structuredClone(window.uiContractAccountDeletion);

function AccountDeletionHost(): React.JSX.Element {
  const state = useRouteProps(readAccountDeletion);
  return (
    <BannerProvider>
      <AccountDeletionCard
        organizationId="00000000-0000-4000-8000-0000000000a1"
        organizationName="Haustechnik Krämer GmbH"
        state={state}
      />
    </BannerProvider>
  );
}

mountFixture(
  <ContractPage>
    <AccountDeletionHost />
  </ContractPage>,
);
