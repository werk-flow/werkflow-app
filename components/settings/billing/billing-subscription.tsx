'use client';

import { useState, type ReactElement } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroup } from '@/components/shared/form-layout';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  cancelWerkflowSubscription,
  resumeWerkflowSubscription,
} from '@/lib/werkflow-billing/billing-actions';
import { WERKFLOW_BILLING_MESSAGES } from '@/lib/werkflow-billing/billing-messages';
import type { SubscriptionState, SubscriptionView } from '@/lib/werkflow-billing/billing-view';
import { formatGermanDate } from '@/lib/utils';
import {
  CANCEL_SUBSCRIPTION,
  CancelTerms,
  RENEWS_MONTHLY,
  SUBSCRIPTION_GROUP,
  SubscribeStep,
  SubscriptionHeading,
  SubscriptionNote,
} from './billing-parts';

const FAILED = 'Das hat nicht geklappt. Versuche es erneut.';
/** Stripe holds the change, but this page shows it only once its signal is recorded. */
const LATER = ' Diese Seite zeigt es in wenigen Minuten an.';

const endDateText = (value: string | null) => formatGermanDate(value, { empty: 'Ende des bezahlten Monats' });

function subscriptionPill(state: SubscriptionState): ReactElement {
  switch (state.kind) {
    case 'active':
      return (
        <StatusPill domain="subscription" state="active">
          Aktiv
        </StatusPill>
      );
    case 'ending':
      return (
        <StatusPill domain="subscription" state="ending">
          Gekündigt zum {endDateText(state.endsAt)}
        </StatusPill>
      );
    case 'payment_open':
      return (
        <StatusPill domain="subscription" state="payment_open">
          Zahlung offen
        </StatusPill>
      );
    case 'ended':
      return (
        <StatusPill domain="subscription" state="ended">
          Beendet
        </StatusPill>
      );
    case 'unknown':
      return (
        <StatusPill domain="subscription" state="unknown">
          Wird aktualisiert
        </StatusPill>
      );
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

function stateText(state: SubscriptionState): string {
  switch (state.kind) {
    case 'active':
      return RENEWS_MONTHLY;
    case 'ending':
      return `Du hast gekündigt. Dein Zugang läuft bis zum ${endDateText(state.endsAt)}, bis dahin kannst du die Kündigung zurücknehmen.`;
    case 'payment_open':
      return state.ended
        ? 'Die erste Zahlung ist nicht eingegangen, darum hat der Zahlungsdienst das Abo beendet. WerkFlow läuft trotzdem weiter. Schließ das Abo neu ab, am besten mit einer anderen Zahlungsart.'
        : 'Die letzte Zahlung ist nicht eingegangen. Du hast dazu eine E-Mail mit dem nächsten Schritt bekommen.';
    case 'ended':
      return state.endedAt
        ? `Dein Abo ist am ${formatGermanDate(state.endedAt)} ausgelaufen.`
        : 'Dein Abo ist ausgelaufen.';
    case 'unknown':
      return 'Wir gleichen den Stand deines Abos gerade mit dem Zahlungsdienst ab. Schau später noch einmal vorbei.';
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

/** When the paid period ends, for the cancel confirmation. */
function paidUntil(state: SubscriptionState): string | null {
  return state.kind === 'active' ? state.renewsAt : null;
}

/** Applies a cancellation change, then shows the new state on this page. */
function useCancellationChange(organizationId: string) {
  const { showBanner } = useBanner();
  const { refresh } = useRouterRefresh();
  const cancel = useServerAction(() => cancelWerkflowSubscription(organizationId));
  const resume = useServerAction(() => resumeWerkflowSubscription(organizationId));
  const [resumeRefusal, setResumeRefusal] = useState<string | null>(null);

  const confirmCancel = async (): Promise<string | null> => {
    const result = await cancel.run();
    if (!result.success) return describeFailure(result.error, WERKFLOW_BILLING_MESSAGES, FAILED);
    showBanner({
      message: `Dein Abo ist gekündigt. Es läuft bis zum Ende des bezahlten Monats.${result.shown ? '' : LATER}`,
      variant: 'success',
    });
    refresh();
    return null;
  };

  const takeBack = async () => {
    setResumeRefusal(null);
    const result = await resume.run().catch(() => ({ success: false, error: 'unexpected_error' }) as const);
    if (!result.success) {
      setResumeRefusal(describeFailure(result.error, WERKFLOW_BILLING_MESSAGES, FAILED));
      return;
    }
    showBanner({
      message: `Deine Kündigung ist zurückgenommen. Dein Abo läuft weiter.${result.shown ? '' : LATER}`,
      variant: 'success',
    });
    refresh();
  };

  return { confirmCancel, takeBack, resumePending: resume.isPending, resumeRefusal };
}

/** What the Admin can do with the subscription in this state, below its state in words. */
function subscriptionStep(
  { state, canCancel, canResume, canSubscribe }: SubscriptionView,
  change: ReturnType<typeof useCancellationChange>,
  askToCancel: () => void,
): FormGroupProps['state'] {
  const note = <SubscriptionNote text={stateText(state)} />;
  if (canCancel)
    return {
      kind: 'ready',
      sections: [{ fields: note }],
      submit: { label: CANCEL_SUBSCRIPTION, pending: false },
      onSubmit: askToCancel,
    };
  if (canResume)
    return {
      kind: 'ready',
      sections: [{ fields: note }],
      submit: { label: 'Kündigung zurücknehmen', pending: change.resumePending },
      error: change.resumeRefusal,
      onSubmit: () => void change.takeBack(),
    };
  if (!canSubscribe) return { kind: 'read', content: note };
  return {
    kind: 'read',
    content: (
      <>
        {note}
        <SubscribeStep label={state.kind === 'ended' ? 'Abo abschließen' : 'Abo neu abschließen'} />
      </>
    ),
  };
}

/** The organization's subscription: its state in plain German, and cancelling or taking a cancellation back. */
export function BillingSubscription({
  organizationId,
  subscription,
  stale,
}: {
  organizationId: string;
  subscription: SubscriptionView;
  stale: NonNullable<FormGroupProps['stale']>;
}) {
  const { state, canCancel, canResume } = subscription;
  const change = useCancellationChange(organizationId);
  const [cancelling, setCancelling] = useState(false);
  // Cancelled elsewhere while the question was open: it must not come back with a later state.
  if (cancelling && !canCancel) setCancelling(false);
  return (
    <>
      <FormGroup
        id={SUBSCRIPTION_GROUP.id}
        title={SUBSCRIPTION_GROUP.title}
        heading={<SubscriptionHeading pill={subscriptionPill(state)} />}
        first
        // Cancelling is offered, never urged.
        primary={canResume}
        stale={stale}
        state={subscriptionStep(subscription, change, () => setCancelling(true))}
      />
      {canCancel && (
        <ConfirmActionDialog
          open={cancelling}
          onOpenChange={setCancelling}
          title="Abo kündigen?"
          description={<CancelTerms paidUntil={endDateText(paidUntil(state))} />}
          confirmLabel={CANCEL_SUBSCRIPTION}
          // After a renewal the date above would be a month too early, and the server could not tell.
          confirmDisabled={stale.stale}
          onConfirm={change.confirmCancel}
        >
          {stale.stale && (
            <StaleRegion stale onRetry={stale.onRetry}>
              {null}
            </StaleRegion>
          )}
        </ConfirmActionDialog>
      )}
    </>
  );
}
