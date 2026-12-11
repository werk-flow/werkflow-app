'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createExtraOffer } from '@/lib/orders/extra-actions';
import type { OfficeOrderExtra } from '@/lib/orders/extra-types';

const FAILED = 'Das Nachtragsangebot konnte nicht angelegt werden. Versuche es erneut.';
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  order_extra_changed: 'Der Nachtrag wurde inzwischen geändert. Lade die Seite neu und prüfe ihn erneut.',
  order_extra_withdrawn: 'Der Nachweis wurde zurückgezogen. Der Nachtrag wartet auf eine neue Einreichung.',
  order_extra_declined: 'Der Nachtrag ist abgelehnt.',
  extra_offer_open: 'Zu diesem Nachtrag gibt es schon ein offenes Nachtragsangebot. Lade die Seite neu.',
  extra_offer_accepted: 'Das Nachtragsangebot zu dieser Fassung ist schon angenommen.',
  order_not_found: 'Zu dieser Arbeit gibt es keinen Auftrag und keinen Festpreis mehr.',
  client_required: 'Die Arbeit hat noch keinen Kunden. Lege zuerst einen Kunden fest.',
  client_archived: 'Der Kunde ist archiviert.',
  extra_rates_agreed: 'Diese Fassung ist schon nach Aufwand vereinbart.',
  save_outcome_unknown: 'Ob das Nachtragsangebot angelegt wurde, ist unklar. Versuche es erneut.',
};

/** Failures after which the offer may exist: the next press keeps the key and opens it. */
const OUTCOME_UNKNOWN = new Set(['save_outcome_unknown', 'unexpected_error']);

/**
 * „Nachtragsangebot erstellen“: a draft offer for the Nachtrag, which opens in
 * the offer editor. A press repeated after a lost answer opens the first one.
 */
export function ExtraOfferButton({ extra, disabled }: { extra: OfficeOrderExtra; disabled: boolean }) {
  const router = useRouter();
  const attempt = usePayloadAttemptKey();
  const { run, isPending } = usePendingTask();
  const [error, setError] = useState<string | null>(null);

  const create = () => {
    const attemptKey = attempt.keyFor(`${extra.id}:${extra.version}`);
    void run(async () => {
      setError(null);
      const result = await createExtraOffer({
        extraId: extra.id,
        expectedVersion: extra.version,
        attemptKey,
      }).catch(() => null);
      if (!result?.success) {
        // A lost answer keeps the key, so the next press opens the offer it may have written.
        if (result && !OUTCOME_UNKNOWN.has(result.error)) attempt.settle();
        setError(result ? describeFailure(result.error, FAILURE_MESSAGES, FAILED) : FAILED);
        return;
      }
      router.push(`/angebote/${result.offerId}`);
      return untilPageLeaves();
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        pending={isPending}
        onClick={create}
      >
        Nachtragsangebot erstellen
      </Button>
      {error && <ErrorText className="basis-full">{error}</ErrorText>}
    </>
  );
}
