import { DocumentDropTargetsFixture } from '../document-rows-fixture';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <DocumentDropTargetsFixture />
  </BannerProvider>,
);
