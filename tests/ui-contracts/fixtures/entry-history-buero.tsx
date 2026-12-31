import { BannerProvider } from '@/components/ui/banner';
import { EntryHistoryFixture } from '../entry-history-fixture';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      <EntryHistoryFixture />
    </main>
  </BannerProvider>,
);
