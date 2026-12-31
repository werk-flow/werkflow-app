import { FieldRecordFixture } from '../foundation-field-record';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { BannerProvider } from '@/components/ui/banner';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { LifecycleRouteFixture } from '../lifecycle-route-fixture';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <ClockStateProvider>
      <main>
        <h1>Komponentenverträge</h1>
        {window.uiContractFieldTabs ? (
          <RealtimeProvider>
            <FieldRecordFixture execution={<LifecycleRouteFixture fieldMode />} />
          </RealtimeProvider>
        ) : (
          <LifecycleRouteFixture fieldMode />
        )}
      </main>
    </ClockStateProvider>
  </BannerProvider>,
);
