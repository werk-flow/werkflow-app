'use client';

import { Pencil, Phone, Plus, Navigation, ReceiptText } from 'lucide-react';
import type { ComponentProps, ReactElement } from 'react';

import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
  resolveVisibleAuftraegeColumns,
} from '@/lib/jobs/auftraege-table-columns';

const noop = () => undefined;
const ADD = { label: 'Hinzufügen', icon: Plus, onClick: noop };
const CHANGE = { label: 'Ändern', icon: Pencil, onClick: noop };

/** A section whose heading, action included, holds its place as bars. */
function loadingGroup(
  id: string,
  title: string,
  skeleton: ReactElement,
  options: Pick<ComponentProps<typeof Section>, 'density' | 'action'> = {},
) {
  return {
    id,
    state: {
      kind: 'loading',
      skeleton: <Section title={title} {...options} state={{ kind: 'loading', skeleton }} />,
    } as const,
  };
}

/** A name, a role and the lines under it: one contact or one site. */
const FACT_LINES = (
  <div className="grid gap-2">
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-4 w-3/4" />
  </div>
);

const loadingFacts = (labels: readonly string[]) => (
  <div className="hyphens-auto">
    <MetadataSection
      variant="compact"
      loading
      isEditable={false}
      fields={labels.map((label) => ({ label, value: null }))}
    />
  </div>
);

// The customer's own list leaves the customer out.
const WORK_COLUMNS = resolveVisibleAuftraegeColumns(DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS, {
  hideClientColumn: true,
});

const WORK = (
  <div className="space-y-4">
    <div className="flex items-center justify-between gap-2">
      <Skeleton className="h-6 w-56" />
      <ButtonSkeleton size="sm" variant="outline">
        <Plus aria-hidden />
        Erstellen
      </ButtonSkeleton>
    </div>
    <Skeleton className="h-9 w-full" />
    <AuftraegeTableSkeleton count={5} showActions visibleColumns={WORK_COLUMNS} />
  </div>
);

const OFFERS = (
  <div className="divide-y border-y">
    {[0, 1, 2].map((row) => (
      <RecordRow key={row} loading kind="file" icon="offer" title="" meta="Angebot" />
    ))}
  </div>
);

const HISTORY = (
  <div className="divide-y border-b">
    {[0, 1, 2, 3].map((row) => (
      <RecordRow key={row} loading kind="history" date="">
        {null}
      </RecordRow>
    ))}
  </div>
);

const DOCUMENTS = (
  <ContextualDocumentsSkeleton
    title="Dokumente"
    description="Verträge, Angebote, Rechnungen und weitere Kundendokumente."
    canUpload
    canAttach
    emphasizeUpload={false}
  />
);

const TEXT = <Skeleton className="h-5 w-3/4" />;

/** The customer page while it loads: the record's own frame, its sections as bars. */
export function KundenDetailPageSkeleton() {
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Kunden', href: '/kunden' }}
      fallback="Kunde"
      state={{
        kind: 'loading',
        customer: true,
        address: true,
        action: { label: 'Rechnung erstellen', icon: ReceiptText },
        menu: true,
        quick: [
          { label: 'Anrufen', icon: Phone },
          { label: 'Route', icon: Navigation },
        ],
        facts: [
          loadingGroup('ansprechpartner', 'Ansprechpartner', FACT_LINES, { density: 'fact', action: ADD }),
          loadingGroup('einsatzorte', 'Einsatzorte', FACT_LINES, { density: 'fact', action: ADD }),
          loadingGroup(
            'kontaktvorgaben',
            'Kontaktvorgaben',
            loadingFacts([
              'Bevorzugter Kontakt',
              'Bevorzugter Kanal',
              'Kontaktzeit',
              'Sprache / Barrierefreiheit',
            ]),
            { density: 'fact', action: { ...ADD, label: 'Präferenz' } },
          ),
          loadingGroup(
            'kundendetails',
            'Kundendetails',
            loadingFacts([
              'Name',
              'Typ',
              'Kundennummer',
              'Kundennummer im Altsystem',
              'Telefon',
              'E-Mail',
              'Adresse',
              'Notizen',
              'Erstellt am',
            ]),
            { density: 'fact' },
          ),
        ],
        main: [
          loadingGroup('arbeit', 'Zugeordnete Aufträge & Projekte', WORK),
          loadingGroup('nachfassaktionen', 'Nachfassaktionen', TEXT, {
            action: { ...ADD, label: 'Anlegen' },
          }),
          loadingGroup('angebote', 'Angebote', OFFERS),
        ],
        side: {
          afterMain: [
            loadingGroup('konditionen', 'Konditionen', TEXT, { action: CHANGE }),
            loadingGroup('zahlungsbedingungen', 'Zahlungsbedingungen', TEXT, { action: CHANGE }),
          ],
          afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: DOCUMENTS } }],
        },
        history: [loadingGroup('kundenhistorie', 'Kundenhistorie', HISTORY)],
      }}
    />
  );
}
