import { BannerProvider } from '@/components/ui/banner';
import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      <PersonnelOwnActionsSection />
    </main>
  </BannerProvider>,
);
