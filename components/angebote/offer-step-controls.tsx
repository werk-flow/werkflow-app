'use client';

import { CheckCircle2, CircleX, FileText, Pencil, Undo2 } from 'lucide-react';

import { RecordNextStep } from '@/components/shared/record-groups';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import type { AcceptanceRevision } from './offer-acceptance-dialog';
import type { OfferReasonStep } from './offer-decision-reason';
import { useOpenOfferStep } from './offer-steps';

// The controls that open the offer's steps. The dialogs live in `OfferSteps`, which outlasts them.

/**
 * A step that changes the status takes its control off the page. The focus then goes to the control of
 * the step that follows: from sending to the Annahme, from there to the work.
 */
const NEXT_STEP = 'offer-next-step';

const REASON_ACTIONS = {
  abgelehnt: { label: 'Ablehnung erfassen', icon: CircleX },
  zurueckgezogen: { label: 'Zurückziehen', icon: Undo2 },
  annahme: { label: 'Annahme zurücknehmen', icon: Undo2 },
} as const;

/** „Bearbeiten“ of a sent offer and the rare steps on its sent revision. */
export function OfferToolsMenu({
  revisable = false,
  reasons,
}: {
  /** The offer can start its next revision. */
  revisable?: boolean;
  reasons: readonly OfferReasonStep[];
}) {
  const open = useOpenOfferStep();
  // The server's HTML shows both controls before their handlers are there.
  const disabled = !useHydrated();
  return (
    <RecordToolsMenu
      disabled={disabled}
      {...(revisable && {
        action: {
          id: 'bearbeiten',
          label: 'Bearbeiten',
          icon: Pencil,
          focusKey: 'offer-edit',
          disabled,
          onClick: () => open({ step: 'revision' }),
        },
      })}
      menu={reasons.map((reason) => ({
        ...REASON_ACTIONS[reason],
        id: reason,
        onClick: () => open({ step: 'begruenden', reason }),
      }))}
    />
  );
}

/** The step a sent offer waits for: what the customer decided on its newest revision. */
export function OfferAcceptanceStep({ sent, detail }: { sent: AcceptanceRevision; detail: string }) {
  const open = useOpenOfferStep();
  // The server's HTML shows the step before its handler is there.
  const disabled = !useHydrated();
  return (
    <RecordNextStep
      step={{
        title: 'Entscheidung des Kunden',
        detail,
        action: {
          id: 'annehmen',
          label: 'Annahme erfassen',
          icon: CheckCircle2,
          focusKey: NEXT_STEP,
          disabled,
          onClick: () => open({ step: 'annehmen', sent }),
        },
      }}
    />
  );
}

/** The step an accepted offer waits for until it has become work. */
export function OfferConversionStep() {
  const open = useOpenOfferStep();
  // The server's HTML shows the step before its handler is there.
  const disabled = !useHydrated();
  return (
    <RecordNextStep
      step={{
        title: 'Angebot angenommen',
        detail: 'Der Auftragsumfang wird einmal zur Arbeit.',
        action: {
          id: 'umwandeln',
          label: 'In Arbeit übernehmen',
          icon: CheckCircle2,
          focusKey: NEXT_STEP,
          disabled,
          onClick: () => open({ step: 'umwandeln' }),
        },
      }}
    />
  );
}

/** „Annahme erfassen“ of the sent revision while the next one is a draft, whose filled button saves. */
export function OfferDraftAcceptance({ sent }: { sent: AcceptanceRevision }) {
  const open = useOpenOfferStep();
  const hydrated = useHydrated();
  return (
    <Button
      type="button"
      variant="outline"
      data-focus-key={NEXT_STEP}
      disabled={!hydrated}
      onClick={() => open({ step: 'annehmen', sent })}
    >
      <CheckCircle2 />
      Annahme erfassen
    </Button>
  );
}

/** „Vorschau“ of a draft, from which it is recorded as sent. */
export function OfferPreviewButton() {
  const open = useOpenOfferStep();
  const hydrated = useHydrated();
  return (
    <Button
      type="button"
      variant="outline"
      data-focus-key={NEXT_STEP}
      disabled={!hydrated}
      onClick={() => open({ step: 'vorschau' })}
    >
      <FileText />
      Vorschau
    </Button>
  );
}
