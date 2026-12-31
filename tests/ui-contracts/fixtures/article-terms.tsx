import { ArticleTermsContractFixture } from '../article-terms-boundaries';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <ArticleTermsContractFixture />
  </BannerProvider>,
);
