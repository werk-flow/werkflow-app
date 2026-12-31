import { BannerProvider } from '@/components/ui/banner';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { LifecycleRouteFixture } from '../lifecycle-route-fixture';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      {/* The spec emits events through the fake channel (calendar-service-boundaries.tsx). */}
      <RealtimeProvider>
        <LifecycleRouteFixture />
      </RealtimeProvider>
    </main>
  </BannerProvider>,
);
