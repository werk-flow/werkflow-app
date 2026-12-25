'use client';

import { Pencil, Phone, Plus, Navigation, ReceiptText, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { WorkListSkeleton } from '@/components/auftraege/list/work-list-skeleton';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import {
  FactLinesSkeleton,
  FactsSkeleton,
  HistoryRowsSkeleton,
  OfferRowsSkeleton,
  TextLineSkeleton,
} from '@/components/kunden/customer-section-skeletons';
import { RecordPage } from '@/components/shared/record-page';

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

const DOCUMENTS = (
  <ContextualDocumentsSkeleton
    title="Dokumente"
    description="Verträge, Angebote, Rechnungen und weitere Kundendokumente."
    canUpload
    canAttach
    emphasizeUpload={false}
  />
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
        address: true,
        action: { label: 'Rechnung erstellen', icon: ReceiptText },
        menu: true,
        quick: [
          { label: 'Anrufen', icon: Phone },
          { label: 'Route', icon: Navigation },
        ],
        facts: [
          loadingGroup('ansprechpartner', 'Ansprechpartner', <FactLinesSkeleton />, {
            density: 'fact',
            action: ADD,
          }),
          loadingGroup('einsatzorte', 'Einsatzorte', <FactLinesSkeleton />, { density: 'fact', action: ADD }),
          loadingGroup(
            'kontaktvorgaben',
            'Kontaktvorgaben',
            <FactsSkeleton
              labels={[
                'Bevorzugter Kontakt',
                'Bevorzugter Kanal',
                'Kontaktzeit',
                'Sprache / Barrierefreiheit',
              ]}
            />,
            { density: 'fact', action: { ...ADD, label: 'Präferenz' } },
          ),
          loadingGroup(
            'kundendetails',
            'Kundendetails',
            <FactsSkeleton
              labels={[
                'Name',
                'Typ',
                'Kundennr.',
                'Kundennr. im Altsystem',
                'Telefon',
                'E-Mail',
                'Adresse',
                'Notizen',
                'Erstellt am',
              ]}
            />,
            { density: 'fact' },
          ),
        ],
        main: [
          loadingGroup('arbeit', 'Aufträge & Projekte', <WorkListSkeleton />, {
            action: { ...ADD, label: 'Erstellen' },
          }),
          loadingGroup('nachfassaktionen', 'Nachfassaktionen', <TextLineSkeleton />, {
            action: { ...ADD, label: 'Anlegen' },
          }),
          loadingGroup('angebote', 'Angebote', <OfferRowsSkeleton />),
        ],
        side: {
          afterMain: [
            loadingGroup('konditionen', 'Konditionen', <TextLineSkeleton />, { action: CHANGE }),
            loadingGroup('zahlungsbedingungen', 'Zahlungsbedingungen', <TextLineSkeleton />, {
              action: CHANGE,
            }),
          ],
          afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: DOCUMENTS } }],
        },
        history: [loadingGroup('kundenhistorie', 'Kundenhistorie', <HistoryRowsSkeleton />)],
      }}
    />
  );
}
