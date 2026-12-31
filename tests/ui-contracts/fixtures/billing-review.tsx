import { BillingReviewContractFixture } from '../billing-review-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <BillingReviewContractFixture />
  </BannerProvider>,
);
