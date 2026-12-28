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
  const density = wide ? 'fact' : 'regular';
  return (
    <ComparisonFacts>
      <Section title={title} density={density} state={{ kind: 'ready', content: children }} />
    </ComparisonFacts>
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

function loadingInvoiceChecks(wide: boolean) {
  const checks = Array.from({ length: wide ? 2 : 5 }, (_, index) => (
    <TextPlaceholder key={index} width="w-3/4" />
  ));
  const skeleton = (
    <>
      {checks[0]}
      <div>{checks.slice(1)}</div>
    </>
  );
  return {
    id: 'pruefung',
    title: 'Prüfung',
    density: 'compact',
    stacked: true,
    state: { kind: 'loading', skeleton },
  } as const;
}

export function IncomingRecordSkeleton() {
  const wide = useMediaQuery('(min-width: 48rem)');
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
        main: [loadingInvoiceChecks(wide)],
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
