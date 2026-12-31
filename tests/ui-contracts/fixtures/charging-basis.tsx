import { ChargingBasisContractFixture } from '../charging-basis-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <ChargingBasisContractFixture />
  </BannerProvider>,
);
