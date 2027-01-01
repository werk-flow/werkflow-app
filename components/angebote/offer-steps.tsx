'use client';

import { createContext, type ReactNode, use, useState } from 'react';

import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { OfferDetail, OfferRevision } from '@/lib/offers/types';
import type { OfferExtraBlock } from '@/lib/orders/types';
import { type AcceptanceRevision, AcceptOfferDialog } from './offer-acceptance-dialog';
import { OfferConversionDialog } from './offer-conversion-dialog';
import { OfferReasonDialog, type OfferReasonStep } from './offer-decision-reason';
import { StartOfferRevisionDialog } from './offer-revision-start';
import { OfferPreviewDialog } from './offer-sending';

type OpenedStep =
  | { step: 'vorschau' | 'revision' | 'umwandeln' }
  | { step: 'begruenden'; reason: OfferReasonStep }
  | { step: 'annehmen'; sent: AcceptanceRevision };

const OfferStepContext = createContext<((step: OpenedStep) => void) | null>(null);

/** Opens a step of the offer from wherever its page shows the control. */
export function useOpenOfferStep(): (step: OpenedStep) => void {
  const open = use(OfferStepContext);
  if (!open) throw new Error('useOpenOfferStep needs OfferSteps');
  return open;
}

/**
 * The offer's dialogs, outside the draft form and the record that replace each other. A step that
 * changes the status takes its control off the page; its dialog stays until the change has settled
 * and its banner shows.
 */
export function OfferSteps({
  offer,
  newest,
  extraBlock,
  children,
}: {
  offer: OfferDetail;
  /** The newest sent revision, if one was sent. */
  newest: OfferRevision | undefined;
  /** Why its Nachtrag keeps the offer from being sent or accepted. */
  extraBlock: OfferExtraBlock;
  children: ReactNode;
}) {
  // The page shows the current names and addresses of customer, Einsatzort, contact and responsible person.
  useRealtimeRouterRefresh({
    tables: [
      'offers',
      'clients',
      'client_sites',
      'client_contacts',
      'profile_signals',
      // Who may be responsible for the offer.
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  const [opened, setOpened] = useState<OpenedStep | null>(null);
  const close = () => setOpened(null);
  return (
    <OfferStepContext value={setOpened}>
      {children}
      {opened?.step === 'vorschau' && (
        <OfferPreviewDialog
          offer={offer}
          sendable={offer.status === 'entwurf'}
          extraBlock={extraBlock}
          onClose={close}
        />
      )}
      {opened?.step === 'annehmen' && newest && (
        <AcceptOfferDialog
          offer={offer}
          revision={newest}
          sent={opened.sent}
          extraBlock={extraBlock}
          onClose={close}
        />
      )}
      {opened?.step === 'begruenden' && (
        <OfferReasonDialog offer={offer} step={opened.reason} onClose={close} />
      )}
      {opened?.step === 'umwandeln' && <OfferConversionDialog offer={offer} onClose={close} />}
      {newest && (
        <StartOfferRevisionDialog
          offer={offer}
          sentRevision={newest.revision}
          open={opened?.step === 'revision'}
          onOpenChange={(open) => setOpened(open ? { step: 'revision' } : null)}
        />
      )}
    </OfferStepContext>
  );
}
