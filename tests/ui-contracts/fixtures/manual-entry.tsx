import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { AreaNav } from '@/components/shared/area-nav';
import { ManualEntryButton } from '@/components/zeiterfassung/manual-entry-button';
import { TimeAreaFrame } from '@/components/zeiterfassung/time-area-frame';
import { CLOCK_USER_ID } from '../clock-state-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <RealtimeProvider>
      {/* The area's tabs follow the button in the head, as in the layout. */}
      <TimeAreaFrame
        nav={
          <AreaNav
            items={[{ href: '/zeiterfassung/zeitkonto', label: 'Zeitkonto' }]}
            ariaLabel="Arbeitszeitmanagement"
          />
        }
      >
        <ManualEntryButton currentUserId={CLOCK_USER_ID} />
      </TimeAreaFrame>
    </RealtimeProvider>
  </ContractPage>,
);
