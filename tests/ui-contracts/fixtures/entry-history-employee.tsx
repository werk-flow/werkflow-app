import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      <EntryHistory organizationId="contract-organization" showDirectEntryChanges={false} />
    </main>
  </BannerProvider>,
);
