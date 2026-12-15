'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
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

const FAILED = 'Das hat nicht geklappt. Versuche es erneut.';
/** Stripe holds the change, but this page shows it only once its signal is recorded. */
const LATER = ' Diese Seite zeigt es in wenigen Minuten an.';

const endDateText = (value: string | null) => formatGermanDate(value, { empty: 'Ende des bezahlten Monats' });

function subscriptionBadge(state: SubscriptionState): ReactNode {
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
      return 'Dein Abo verlängert sich jeden Monat. Du kannst jederzeit kündigen, die Kündigung gilt zum Ende des bezahlten Monats.';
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

/** The organization's subscription: its state in plain German, and cancelling or taking a cancellation back. */
export function BillingSubscriptionCard({
  organizationId,
  subscription,
}: {
  organizationId: string;
  subscription: SubscriptionView;
}) {
  const { state, canCancel, canResume, canSubscribe } = subscription;
  const change = useCancellationChange(organizationId);
  const periodEnd = endDateText(paidUntil(state));

  return (
    <Card>
      <CardHeader>
        {/* The badge wraps under the title on a phone instead of narrowing the text beside it. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CardTitle>Dein WerkFlow-Abo</CardTitle>
          {subscriptionBadge(state)}
        </div>
        <CardDescription>{stateText(state)}</CardDescription>
      </CardHeader>
      {(canCancel || canResume || canSubscribe) && (
        <CardContent className="space-y-2">
          {canCancel && (
            <ConfirmActionDialog
              trigger={
                <Button type="button" variant="outline">
                  Abo kündigen
                </Button>
              }
              title="Abo kündigen?"
              description={
                <>
                  <p>
                    Die Kündigung gilt zum Ende des bezahlten Monats. Dein Zugang läuft bis zum {periodEnd},
                    danach bucht WerkFlow nichts mehr ab.
                  </p>
                  <p className="mt-2">
                    Bis dahin kannst du die Kündigung hier zurücknehmen. Bezahlte Zeit wird nicht anteilig
                    erstattet.
                  </p>
                </>
              }
              confirmLabel="Abo kündigen"
              onConfirm={change.confirmCancel}
            />
          )}
          {canResume && (
            <>
              <Button type="button" pending={change.resumePending} onClick={() => void change.takeBack()}>
                Kündigung zurücknehmen
              </Button>
              <ErrorText>{change.resumeRefusal}</ErrorText>
            </>
          )}
          {canSubscribe && (
            <Button asChild>
              <Link href="/upgrade">
                {state.kind === 'ended' ? 'Abo abschließen' : 'Abo neu abschließen'}
              </Link>
            </Button>
          )}
        </CardContent>
      )}
    </Card>
  );
}
