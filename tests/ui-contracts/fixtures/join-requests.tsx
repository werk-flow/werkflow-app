import { BannerProvider } from '@/components/ui/banner';
import { JoinRequestsSection } from '@/components/mitarbeiter/join-requests-section';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      <JoinRequestsSection
        requests={[
          {
            id: 'contract-request-rita',
            name: 'Rita Requester',
            email: 'rita@example.test',
            requestedAt: '2026-10-02T08:00:00.000Z',
          },
          {
            id: 'contract-request-sven',
            name: 'Sven Second',
            email: null,
            requestedAt: '2026-10-02T09:00:00.000Z',
          },
        ]}
      />
    </main>
  </BannerProvider>,
);
