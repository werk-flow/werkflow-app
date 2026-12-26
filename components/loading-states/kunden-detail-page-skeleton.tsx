'use client';

import { Pencil, Phone, Plus, Navigation, ReceiptText, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { TIMELINE_FILTERS } from '@/components/kunden/customer-timeline-section';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import {
  DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
  resolveVisibleAuftraegeColumns,
} from '@/lib/jobs/auftraege-table-columns';

const ADD = { label: 'Hinzufügen', icon: Plus, loading: true } as const;
const CHANGE = { label: 'Ändern', icon: Pencil, loading: true } as const;

/** Every section here is on each customer's page, so its real heading stands while its content loads. */
function loadingGroup(
  id: string,
  title: string,
  skeleton: ReactElement,
  options: { density?: 'fact'; action?: { label: string; icon: LucideIcon; loading: true } } = {},
) {
  return { id, title, ...options, state: { kind: 'loading', skeleton } as const };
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
        <Plus className="size-3.5" />
        <span className="sr-only sm:not-sr-only">Erstellen</span>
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
  <div className="grid gap-4">
    <TabStripSkeleton labels={TIMELINE_FILTERS.map(({ label }) => label)} />
    <div className="divide-y border-b">
      {[0, 1, 2, 3].map((row) => (
        <RecordRow key={row} loading kind="history" date="">
          {null}
        </RecordRow>
      ))}
    </div>
  </div>
);

const DOCUMENTS = (
  <ContextualDocumentsSkeleton title="Dokumente" bare canUpload canAttach emphasizeUpload={false} />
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
              'Kundennr.',
              'Kundennr. im Altsystem',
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
