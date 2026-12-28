'use client';

import { Check, Pencil, Phone, Plus, Navigation, ReceiptText, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { WorkStatusTabs } from '@/components/auftraege/list/work-status-tabs';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { TIMELINE_FILTERS } from '@/components/kunden/customer-timeline-section';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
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
      <svg />
      Rollen verwalten
    </ButtonSkeleton>
  </div>
);

const loadingFacts = (labels: readonly string[]) => (
  <div className="hyphens-auto">
    <MetadataFacts loading fields={labels.map((label) => ({ label, value: '' }))} />
  </div>
);

/** The active list reserves the search, filter and sort, then one menu beside each link. */
const WORK = (
  <div className="min-w-0 space-y-4">
    <WorkStatusTabs loading />
    <div className="min-w-0 space-y-2">
      <div className="flex items-center gap-2">
        <Skeleton className="h-11 min-w-0 flex-1 md:h-9" />
        <ButtonSkeleton variant="outline">
          <svg />
          <span className="hidden sm:inline">Filter</span>
        </ButtonSkeleton>
        <IconButtonSkeleton />
      </div>
      <div className="divide-y border-y">
        {[0, 1, 2].map((row) => (
          <RecordRow
            key={row}
            loading
            kind="dated"
            date=""
            time="08:00"
            title=""
            meta="Auftrag"
            status={<span className="h-[22px] w-20" />}
            actions={<IconButtonSkeleton />}
          />
        ))}
      </div>
    </div>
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
    <RecordPageFrame
      variant="standard"
      back={{ label: 'Kunden', href: '/kunden' }}
      fallback="Kunde"
      state={{
        kind: 'loading',
        customer: true,
        address: true,
        next: {
          title: 'Nächster Schritt: Freigabe für die Arbeiten einholen',
          detail:
            'Zuständige Person · fällig am nächsten Arbeitstag · Bitte vor Beginn noch einmal telefonisch melden.',
          action: { label: 'Erledigen', icon: Check },
          secondary: [{ label: 'Bearbeiten', icon: Pencil }],
        },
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
          loadingGroup('arbeit', 'Aufträge & Projekte', WORK, {
            action: { ...ADD, label: 'Erstellen' },
          }),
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
