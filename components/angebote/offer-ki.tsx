'use client';

import { createContext, type ReactNode, use } from 'react';

import { useKiPanel } from '@/components/ki/ki-panel-button';
import { useOfferUnsaved } from './offer-unsaved';

type KiStart = { button: ReturnType<typeof useKiPanel>['button']; atStart: boolean };

const OfferKiContext = createContext<KiStart | null>(null);

/**
 * „Mit KI erstellen“ on an offer in „Entwurf“ (werk-flow/werkflow-planning#541):
 * WerkFlow KI's panel with the offer as its subject. Each message names the
 * content version the page loaded, and none while the editor holds unsaved
 * changes, so a draft never writes over newer or unsaved office content.
 * The panel belongs to the draft, not to its button: the KI fills an empty
 * draft while the panel is open, and the button then moves to the header.
 */
export function OfferKi({
  organizationId,
  userId,
  role,
  offer,
  children,
}: {
  organizationId: string;
  userId: string;
  role: 'admin' | 'buero';
  offer: { id: string; contentVersion: number; empty: boolean };
  children: ReactNode;
}) {
  const unsaved = useOfferUnsaved();
  const { button, panel } = useKiPanel({
    organizationId,
    userId,
    role,
    subject: { kind: 'angebot', id: offer.id, ...(unsaved ? {} : { version: offer.contentVersion }) },
  });
  return (
    <OfferKiContext value={{ button, atStart: offer.empty && !unsaved }}>
      {children}
      {panel}
    </OfferKiContext>
  );
}

/** The button in the draft's header, once the draft holds positions. */
export function OfferKiButton() {
  const ki = use(OfferKiContext);
  return ki && !ki.atStart ? ki.button() : null;
}

/** The same button as one of the first choices on an empty draft; null without the released KI. */
export function useOfferKiStart(): ReactNode {
  const ki = use(OfferKiContext);
  return ki?.atStart ? ki.button('form-submit') : null;
}
