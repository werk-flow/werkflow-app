import { CustomerConditionsSectionContractFixture } from '../customer-conditions-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <CustomerConditionsSectionContractFixture />
  </BannerProvider>,
);
