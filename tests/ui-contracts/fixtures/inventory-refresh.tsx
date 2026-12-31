import { InventoryRefreshContractFixture } from '../inventory-unit-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <InventoryRefreshContractFixture />
  </BannerProvider>,
);
