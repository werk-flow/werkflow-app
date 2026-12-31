import { CustomerPaymentTermsContractFixture } from '../customer-payment-terms-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <CustomerPaymentTermsContractFixture />
  </BannerProvider>,
);
