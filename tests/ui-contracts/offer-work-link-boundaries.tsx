import { OfferExtraNote } from '@/components/angebote/offer-extra-note';
import { OfferWorkLink } from '@/components/angebote/offer-work-link';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import type { OfferWork } from '@/lib/orders/types';

// The link from an accepted offer to its work, a standalone job or, with
// `uiContractOfferWorkKind` set to `project` before the bundle loads, a
// project. It is live on the Realtime stub of calendar-service-boundaries.tsx:
// the spec emits row changes and reads the route refreshes the stub records.
// With `uiContractOfferPricesExtra` set, the page is a Nachtragsangebot's.
declare global {
  interface Window {
    uiContractOfferWorkKind?: OfferWork['kind'];
    uiContractOfferPricesExtra?: boolean;
  }
}

const JOB: OfferWork = {
  kind: 'job',
  id: '96000000-0000-4000-8000-000000000001',
  number: 'AUF-2026-041',
  title: 'Heizung Ahornweg 7',
  projectNumber: null,
};
const PROJECT: OfferWork = {
  kind: 'project',
  id: '96000000-0000-4000-8000-000000000002',
  number: 'PRJ-2026-012',
  title: 'Sanierung Ahornweg 7',
  projectNumber: null,
};

export function OfferWorkLinkContractFixture(): React.JSX.Element {
  const work = window.uiContractOfferWorkKind === 'project' ? PROJECT : JOB;
  return (
    <OpenDialogProvider>
      <RealtimeProvider>
        <main>
          {window.uiContractOfferPricesExtra ? (
            <OfferExtraNote
              extra={{ extraId: 'extra', title: 'Heizkörper', current: true, orderOfferNumber: null, work }}
            />
          ) : (
            <OfferWorkLink work={work} />
          )}
        </main>
      </RealtimeProvider>
    </OpenDialogProvider>
  );
}
