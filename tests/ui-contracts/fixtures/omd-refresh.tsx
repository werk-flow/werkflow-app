import { OmdRefreshContractFixture } from '../omd-refresh-fixture';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <OmdRefreshContractFixture />
  </BannerProvider>,
);
