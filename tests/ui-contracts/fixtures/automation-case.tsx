import { AutomationCaseContractFixture } from '../automation-case-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <AutomationCaseContractFixture />
  </BannerProvider>,
);
