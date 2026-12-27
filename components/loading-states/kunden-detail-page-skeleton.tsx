'use client';

import {
  Pencil,
  Phone,
  Plus,
  Navigation,
  ReceiptText,
  SlidersHorizontal,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { ReactElement } from 'react';

import { ACTIVE_FILTER_OPTIONS, filterBarRow } from '@/components/auftraege/list/active-section-frame';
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
  options: {
    density?: 'fact';
    count?: null;
    action?: { label: string; icon: LucideIcon; loading: true };
  } = {},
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

const SITE = (
  <div className="grid gap-2">
    {FACT_LINES}
    <ButtonSkeleton size="sm" variant="ghost">
      <UsersRound aria-hidden />
      Rollen verwalten
    </ButtonSkeleton>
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
  <div className="grid grid-cols-1 gap-2">
    <div className="flex items-center justify-between gap-2">
      <div className="flex flex-wrap gap-1.5">
        {ACTIVE_FILTER_OPTIONS.map(({ value, label }) => (
          <Skeleton key={value} className="border border-transparent px-2.5 py-0.5 text-xs font-medium">
            <span className="invisible inline-flex gap-1.5">
              {label}
              <span className="tabular-nums">0</span>
            </span>
          </Skeleton>
        ))}
      </div>
      <ButtonSkeleton size="sm" variant="outline">
        <Plus className="size-3.5" />
        <span className="sr-only sm:not-sr-only">Erstellen</span>
      </ButtonSkeleton>
    </div>
    {filterBarRow({
      search: <Skeleton className="h-11 w-full md:h-9" />,
      toggle: (
        <ButtonSkeleton variant="outline" buttonClassName="gap-1.5">
          <SlidersHorizontal className="size-4" />
          <span className="sr-only sm:not-sr-only">Filter</span>
        </ButtonSkeleton>
      ),
    })}
    <AuftraegeTableSkeleton count={3} showActions visibleColumns={WORK_COLUMNS} />
  </div>
);

// Requests only appear when open, so leave their heading unnamed until the read settles.
const REQUESTS = (
  <div className="grid gap-2.5">
    <Skeleton className="h-5 w-32" />
    <div className="border-y">
      <RecordRow loading kind="dated" date="" title="" status={<span className="h-5 w-16" />} />
    </div>
  </div>
);

const OFFERS = (
  <div className="border-y">
    <RecordRow loading kind="file" icon="offer" title="" status={<span className="h-[22px] w-16" />} />
  </div>
);

// The explanatory sentences wrap onto another line on a phone.
const DESCRIPTION = (
  <div className="grid w-full max-w-md gap-1">
    <Skeleton className="h-5 w-full" />
    <Skeleton className="h-4 w-1/2 sm:hidden" />
  </div>
);

const CONDITIONS = (
  <div className="flex flex-col items-start gap-1.5 py-4">
    <Skeleton className="h-5 w-56" />
    {DESCRIPTION}
    <ButtonSkeleton variant="outline" className="mt-1.5">
      Konditionen festlegen
    </ButtonSkeleton>
  </div>
);

const PAYMENT_TERMS = (
  <div className="grid gap-1">
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-5 w-full" />
    <Skeleton className="h-4 w-full sm:hidden" />
    <Skeleton className="h-4 w-3/4" />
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
        action: { label: 'Rechnung erstellen', icon: ReceiptText },
        menu: true,
        quick: [
          { label: 'Anrufen', icon: Phone },
          { label: 'Route', icon: Navigation },
        ],
        facts: [
          loadingGroup('ansprechpartner', 'Ansprechpartner', FACT_LINES, { density: 'fact', action: ADD }),
          loadingGroup('einsatzorte', 'Einsatzorte', SITE, { density: 'fact', action: ADD }),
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
          loadingGroup('arbeit', 'Zugeordnete Aufträge & Projekte', WORK, { count: null }),
          { id: 'anfragen', state: { kind: 'loading', skeleton: REQUESTS } },
          loadingGroup('nachfassaktionen', 'Nachfassaktionen', DESCRIPTION, {
            action: { ...ADD, label: 'Anlegen' },
          }),
          loadingGroup('angebote', 'Angebote', OFFERS, { count: null }),
        ],
        side: {
          afterMain: [
            loadingGroup('konditionen', 'Konditionen', CONDITIONS),
            loadingGroup('zahlungsbedingungen', 'Zahlungsbedingungen', PAYMENT_TERMS, { action: CHANGE }),
          ],
          afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: DOCUMENTS } }],
        },
        history: [loadingGroup('kundenhistorie', 'Kundenhistorie', HISTORY)],
      }}
    />
  );
}
