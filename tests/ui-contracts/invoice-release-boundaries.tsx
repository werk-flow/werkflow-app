import { useState } from 'react';

import { ReleaseQueue } from '@/components/rechnungen/release-queue';
import { InvoiceReleasePageSkeleton } from '@/components/rechnungen/release-queue-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { ReleaseQueueEntry } from '@/lib/invoices/batch-release';

// The Admin's release list. A held press answers with one released invoice and one the checks refuse;
// the buttons render the page again as a refresh would.

function waiting(index: number, change: Partial<ReleaseQueueEntry> = {}): ReleaseQueueEntry {
  return {
    id: `96000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    version: 3,
    submittedAt: `2037-11-19T08:${String(index).padStart(2, '0')}:00Z`,
    submittedByName: 'Max Mustermann',
    kind: 'rechnung',
    clientName: `Familie Sommer ${index}`,
    recipientName: null,
    workLabel: `Auftrag AUF-2037-${String(index).padStart(3, '0')} · Heizkörper tauschen`,
    grossCents: 12_852,
    skonto: null,
    deductedInvoiceIds: [],
    reasons: [],
    ...change,
  };
}

const ORDINARY = [waiting(1), waiting(2)];
const UNUSUAL = waiting(3, {
  clientName: 'Wohnungseigentümergemeinschaft Rosenstraße 114 bis 122, Verwaltung Lindenhof GmbH',
  recipientName: 'Hausverwaltung Lindenhof GmbH, Abteilung Betriebskosten und Instandhaltung',
  kind: 'schlussrechnung',
  grossCents: 1_234_567,
  skonto: { basisPoints: 200, netCents: 2500 },
  reasons: ['undeducted_instalments', 'other_recipient'],
});
const QUEUES = {
  Gefüllt: [...ORDINARY, UNUSUAL],
  Auffällige: [UNUSUAL],
  Viele: [
    ...Array.from({ length: 23 }, (_, index) => waiting(index + 1)),
    { ...UNUSUAL, id: waiting(40).id },
  ],
  Leer: [],
} satisfies Record<string, ReleaseQueueEntry[]>;
type View = keyof typeof QUEUES | 'Fehler' | 'Lädt';
const VIEWS: readonly View[] = ['Gefüllt', 'Auffällige', 'Viele', 'Leer', 'Fehler', 'Lädt'];

export function InvoiceReleaseContractFixture(): React.JSX.Element {
  const [view, setView] = useState<View>('Gefüllt');
  return (
    <BannerProvider>
      <main className="h-dvh">
        <div role="toolbar" aria-label="Ansichten" className="sr-only">
          {VIEWS.map((name) => (
            <Button type="button" key={name} onClick={() => setView(name)}>
              {name}
            </Button>
          ))}
        </div>
        {view === 'Lädt' ? (
          <InvoiceReleasePageSkeleton />
        ) : view === 'Fehler' ? (
          <ReleaseQueue unavailable={<RegionLoadError title="Die Freigabe konnte nicht geladen werden" />} />
        ) : (
          <ReleaseQueue entries={QUEUES[view]} />
        )}
      </main>
    </BannerProvider>
  );
}
