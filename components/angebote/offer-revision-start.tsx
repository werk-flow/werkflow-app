'use client';

import { Pencil } from 'lucide-react';
import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { startOfferRevision } from '@/lib/offers/actions';
import type { OfferDetail } from '@/lib/offers/types';
import { ownWrites } from '@/lib/realtime/own-writes';

const START_FAILED = 'Die neue Revision konnte nicht angelegt werden. Versuche es erneut.';
const START_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: START_FAILED,
  offer_changed: 'Jemand hat das Angebot gerade geändert. Lade die Seite neu.',
  offer_not_sent: 'Das Angebot wird schon bearbeitet. Lade die Seite neu.',
  offer_not_found: 'Das Angebot gibt es nicht mehr.',
};

/**
 * „Bearbeiten“ of a sent offer: after a confirmation the offer becomes the
 * draft of its next revision, with the Positionen as sent. The sent revision
 * stays as it was and the newest sent one until the next is recorded as sent.
 * Once the page shows the draft (`startable` false) the trigger goes, but an
 * open confirmation stays until its start has settled and its banner shows.
 */
export function StartOfferRevisionButton({
  offer,
  sentRevision,
  startable,
}: {
  offer: Pick<OfferDetail, 'id' | 'offerNumber' | 'version'>;
  /** The newest sent revision, which the draft follows. */
  sentRevision: number;
  /** The offer is sent and no draft of its next revision is open. */
  startable: boolean;
}) {
  const hydrated = useHydrated();
  const { showBanner } = useBanner();
  // One key per sent version: a press repeated after a lost answer gets the first start, and a
  // version sent since, such as revision n+1 from another tab, starts its own next revision.
  const [attempt, setAttempt] = useState(() => ({ version: offer.version, key: crypto.randomUUID() }));
  if (attempt.version !== offer.version) setAttempt({ version: offer.version, key: crypto.randomUUID() });
  // The action's answer carries the page with the draft; the dialog stays pending until it is on screen.
  const settle = useSettleOnChange(offer.version);
  const start = useServerAction(startOfferRevision);
  const next = sentRevision + 1;
  return (
    <ConfirmActionDialog
      trigger={
        startable && (
          <Button variant="outline" size="sm" disabled={!hydrated}>
            <Pencil className="size-4" />
            Bearbeiten
          </Button>
        )
      }
      title={`Revision ${next} bearbeiten?`}
      description={
        <p>
          {`Revision ${sentRevision} bleibt so, wie du sie gesendet hast, mit ihrem PDF. Du bearbeitest einen Entwurf für Revision ${next}. Bis du ihn als gesendet festhältst, bleibt Revision ${sentRevision} die zuletzt gesendete.`}
        </p>
      }
      confirmLabel={`Revision ${next} bearbeiten`}
      onConfirm={async () => {
        const since = settle.markChange();
        // Recorded, so this tab skips the Realtime echo of its own start (lib/realtime/own-writes.ts).
        const result = await ownWrites
          .track(start.run({ offerId: offer.id, expectedVersion: offer.version, attemptKey: attempt.key }))
          .catch(() => null);
        if (!result?.success) {
          return result ? describeFailure(result.error, START_FAILURE_MESSAGES, START_FAILED) : START_FAILED;
        }
        // A view that did not settle already says so; success shows only for a settled view. The
        // revision is the draft the server answered, also one another tab started first.
        if (await settle.confirmChange(since))
          showBanner({
            variant: 'success',
            message: `Revision ${result.revision} von ${offer.offerNumber} ist als Entwurf angelegt.`,
          });
        return null;
      }}
    />
  );
}
