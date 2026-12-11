'use client';

import { KiPanelButton } from '@/components/ki/ki-panel-button';
import { useOfferUnsaved } from './offer-unsaved';

/**
 * „Mit KI erstellen“ on an offer in „Entwurf“ (werk-flow/werkflow-planning#541):
 * WerkFlow KI's panel with the offer as its subject. Each message names the
 * content version the page loaded, and none while the editor holds unsaved
 * changes, so a draft never writes over newer or unsaved office content.
 */
export function OfferKiButton({
  organizationId,
  userId,
  role,
  offerId,
  contentVersion,
}: {
  organizationId: string;
  userId: string;
  role: 'admin' | 'buero';
  offerId: string;
  contentVersion: number;
}): React.JSX.Element {
  const unsaved = useOfferUnsaved();
  return (
    <KiPanelButton
      organizationId={organizationId}
      userId={userId}
      role={role}
      subject={{ kind: 'angebot', id: offerId, ...(unsaved ? {} : { version: contentVersion }) }}
    />
  );
}
