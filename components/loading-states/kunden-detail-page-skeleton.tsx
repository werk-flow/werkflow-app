'use client';

import { Check, Pencil, Phone, Plus, Navigation, ReceiptText, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { WORK } from '@/components/shared/embedded-work-layout';
import { SITE, FACT_LINES } from '@/components/kunden/fact-parts';
import { CONDITIONS, DESCRIPTION, PAYMENT_TERMS } from '@/components/kunden/customer-terms-parts';
import { loadingHistory, REQUESTS, FILE_ROW } from '@/components/kunden/customer-section-parts';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { TIMELINE_FILTERS } from '@/components/kunden/customer-timeline-section';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
const HISTORY = loadingHistory(TIMELINE_FILTERS.map(({ label }) => label));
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

const loadingFacts = (labels: readonly string[]) => (
  <div className="hyphens-auto">
    <MetadataFacts loading fields={labels.map((label) => ({ label, value: '' }))} />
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
      number={null}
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
          loadingGroup('angebote', 'Angebote', FILE_ROW, { count: null }),
          loadingGroup('rechnungen', 'Rechnungen', FILE_ROW, { count: null }),
        ],
        side: {
          afterMain: [
            loadingGroup('konditionen', 'Konditionen', CONDITIONS, { action: CHANGE }),
            loadingGroup('zahlungsbedingungen', 'Zahlungsbedingungen', PAYMENT_TERMS, { action: CHANGE }),
          ],
          afterFacts: [{ id: 'dokumente', state: { kind: 'loading', skeleton: DOCUMENTS } }],
        },
        groupHistory: true,
        history: [loadingGroup('kundenhistorie', 'Kundenhistorie', HISTORY)],
      }}
    />
  );
}
