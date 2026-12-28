'use client';

import { ComparisonFacts } from '@/components/shared/comparison-facts';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { PdfFrame } from '@/components/shared/pdf-frame';
import type { ReactNode } from 'react';
import { TextPlaceholder } from '@/components/shared/record-groups';
import { Section } from '@/components/shared/section';
import { useMediaQuery } from '@/hooks/use-media-query';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { ExternalLink, SquarePen, Truck } from 'lucide-react';

// The narrow facts rail gives every heading inside it the desktop label style.
export function IncomingRecordFacts({ children }: { children: ReactNode }) {
  const wide = useMediaQuery('(min-width: 48rem)');
  const title = 'Rechnungsdaten';
  const pane = <ComparisonFacts>{children}</ComparisonFacts>;
  return wide ? (
    <ComparisonFacts>
      <Section title={title} density="fact" state={{ kind: 'ready', content: children }} />
    </ComparisonFacts>
  ) : (
    <Section title={title} state={{ kind: 'ready', content: pane }} />
  );
}

function loadingInvoiceStep(wide: boolean) {
  return {
    action: { label: 'Lieferant zuordnen', icon: Truck },
    detail: wide,
    ...(!wide && {
      content: (
        <div>
          <TextPlaceholder width="w-3/4" />
          <TextPlaceholder width="w-56" />
        </div>
      ),
    }),
  };
}

export function IncomingRecordSkeleton() {
  const wide = useMediaQuery('(min-width: 48rem)');
  const checks = Array.from({ length: wide ? 2 : 5 }, (_, index) => (
    <TextPlaceholder key={index} width="w-3/4" />
  ));
  const fields = [
    'Lieferant',
    'Nummer',
    'Datum',
    'Brutto',
    'Netto',
    'USt.',
    'Fällig am',
    'Leistung',
    'Bestell\u00adnummer',
    'USt-IdNr.',
  ].map((label) => ({ label, value: '' }));
  const state = { kind: 'loading' } as const;
  return (
    <RecordPageFrame
      variant="standard"
      back={{ label: 'Eingangsrechnungen', href: '/rechnungen/eingang' }}
      fallback="Eingangsrechnung"
      state={{
        kind: 'loading',
        badges: true,
        action: { label: 'Werte korrigieren', icon: SquarePen },
        next: loadingInvoiceStep(wide),
        main: [{ id: 'pruefung', title: 'Prüfung', state: { ...state, skeleton: <>{checks}</> } }],
        facts: [
          {
            id: 'daten',
            state: { ...state, skeleton: <MetadataFacts fields={fields} loading /> },
          },
        ],
        compareFacts: {
          mode: 'read',
          pane: IncomingRecordFacts,
          original: [
            {
              id: 'original',
              title: 'Original',
              action: { label: 'Öffnen', icon: ExternalLink, loading: true },
              state: {
                ...state,
                skeleton: wide ? (
                  <PdfFrame url={undefined} title="Original" loadingLabel="Vorschau wird geladen." />
                ) : (
                  <RecordRow loading kind="file" icon="document" title="" meta="PDF" />
                ),
              },
            },
          ],
        },
        side: {
          afterMain: [
            {
              id: 'positionen',
              title: 'Positionen',
              state: { ...state, skeleton: <ListResultSkeleton status="…" meta="…" /> },
            },
          ],
        },
        history: [
          {
            id: 'verlauf',
            title: 'Verlauf',
            state: {
              ...state,
              skeleton: <RecordRow loading kind="dated" date="" time="…" title="" status={null} />,
            },
          },
        ],
      }}
    />
  );
}
