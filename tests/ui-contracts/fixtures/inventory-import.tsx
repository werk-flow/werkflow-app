import { InventoryImportContractFixture } from '../inventory-import-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <InventoryImportContractFixture />
  </BannerProvider>,
);
