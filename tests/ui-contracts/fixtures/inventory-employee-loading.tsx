import { EmployeeStockLoadingContractFixture } from '../inventory-movements-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <EmployeeStockLoadingContractFixture />
  </BannerProvider>,
);
