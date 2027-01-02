'use client';

import { FileText, Stamp, Undo2 } from 'lucide-react';

import { useOrganization } from '@/components/organization/organization-context';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { canAdminister } from '@/lib/org/can-administer';
import { LOADING_FACTS, LOADING_POSITIONS, LOADING_TERMS, LOADING_TEXTS } from './invoices-skeleton';

/** What a waiting invoice asks of its reader. */
export const WAITING_DETAIL = {
  admin: 'Prüfe die Rechnung und gib sie frei, oder gib sie mit einem Hinweis zurück.',
  buero: 'Bis ein Admin sie freigibt oder zurückgibt, lässt sie sich nicht ändern.',
};

/** An invoice that waits for its release while it loads, for whoever opened it from a list that says so. */
export function InvoiceWaitingSkeleton() {
  const { activeOrg } = useOrganization();
  const isAdmin = activeOrg !== null && canAdminister(activeOrg.role);
  return (
    <RecordPageFrame
      variant="standard"
      back={INVOICES_CRUMB}
      fallback="Rechnung"
      state={{
        kind: 'loading',
        unnumbered: true,
        badges: true,
        customer: true,
        next: {
          // Unseen, it holds the lines a usual name takes.
          title: 'Zur Freigabe vorgelegt von Max Mustermann am 20.10.2030, 08:00.',
          detail: isAdmin ? WAITING_DETAIL.admin : WAITING_DETAIL.buero,
          ...(isAdmin && {
            action: { label: 'Freigeben', icon: Stamp },
            secondary: [
              { label: 'Zurückgeben', icon: Undo2 },
              { label: 'Vorschau', icon: FileText },
            ],
          }),
        },
        main: [LOADING_POSITIONS],
        side: { afterMain: LOADING_TEXTS },
        facts: [
          ...LOADING_FACTS,
          {
            id: 'zahlung',
            title: 'Leistung und Zahlung',
            state: { kind: 'loading', skeleton: <MetadataFacts loading fields={LOADING_TERMS} /> },
          },
        ],
      }}
    />
  );
}
