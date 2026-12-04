import { useEffect, useState } from 'react';
import { WorkChargingBasisSection } from '@/components/auftraege/job-detail/work-charging-basis-section';
import type { ChargingBasisVersion, WorkChargingBases } from '@/lib/orders/charging-basis';

// The Abrechnungsgrundlage section of a job without an order
// (docs/features/commercial-and-finance.md): its dialog saves through the
// action's stand-in (charging-basis-service-boundaries.ts) and stays pending
// until the page's next render carries the new version, which the spec lands
// with `window.landChargingBasisRender`.

declare global {
  interface Window {
    landChargingBasisRender?: () => void;
  }
}

const recorded: ChargingBasisVersion = {
  id: 'contract-basis-recorded',
  version: 1,
  reason: null,
  basis: { kind: 'festpreis', fixedPriceCents: 48_000, fixedPriceText: 'Spülkasten tauschen' },
  skontoTiers: [{ prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 }],
  orderedByName: 'Erika Musterfrau',
  orderedOn: '2026-12-03',
  orderChannel: 'telefon',
  note: '',
  recordedAt: '2026-12-03T08:00:00.000000+00:00',
  recordedBy: 'Max Mustermann',
};

export function ChargingBasisContractFixture(): React.JSX.Element {
  const [bases, setBases] = useState<WorkChargingBases>({ versions: [] });
  useEffect(() => {
    window.landChargingBasisRender = () => setBases({ versions: [recorded] });
  }, []);
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <WorkChargingBasisSection
        target={{ targetType: 'job', targetId: 'contract-job' }}
        bases={bases}
        order="none"
      />
    </main>
  );
}
