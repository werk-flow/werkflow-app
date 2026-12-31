import { AutomationsContractFixture } from '../automations-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <AutomationsContractFixture />
  </BannerProvider>,
);
