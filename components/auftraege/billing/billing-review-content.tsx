'use client';

import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { RecordPage } from '@/components/shared/record-page';
import { useBanner } from '@/components/ui/banner';
import { TextLink } from '@/components/ui/text-link';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { saveBillingStep } from '@/lib/orders/billing-actions';
import type { BillingReview, BillingStep } from '@/lib/orders/billing-types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { reviewFacts } from './billing-review-facts';
import { StepForm, type StepSave } from './billing-step-form';
import { StepHistory } from './billing-step-history';

// Few visits correct a step, so its form downloads on the button's intent.
const lazyCorrectionDialog = lazyDialog(() =>
  import('./billing-correction-dialog').then((mod) => mod.CorrectionDialog),
);

const SAVE_FAILED = 'Der Schritt konnte nicht gespeichert werden. Versuche es erneut.';
const SAVE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: SAVE_FAILED,
  billing_changed: 'Inzwischen wurde ein anderer Abrechnungsschritt gespeichert. Lade die Seite neu.',
  time_changed: 'Gerade wurde Zeit erfasst oder korrigiert. Speichere den Schritt noch einmal.',
  quantity_exceeds_remaining: 'Eine Menge ist größer als das, was noch offen ist. Lade die Seite neu.',
  source_not_found: 'Eine Position gibt es so nicht mehr. Lade die Seite neu.',
  step_not_found: 'Den Schritt, den du korrigierst, gibt es nicht. Lade die Seite neu.',
  step_is_correction: 'Eine Korrektur lässt sich nicht korrigieren. Korrigiere den ursprünglichen Schritt.',
  work_without_order: 'Diese Arbeit hat weder einen Auftragsumfang noch eine Abrechnungsgrundlage.',
  basis_changed: 'Inzwischen wurde die Abrechnungsgrundlage geändert. Lade die Seite neu.',
  work_not_found: 'Diese Arbeit gibt es nicht mehr.',
};

/**
 * Saves one step: a retried unchanged press replays it; the form stays
 * pending until the page shows it. It lives above the forms, which leave
 * with the saved step, so its banner outlives them.
 */
function useStepSave(review: BillingReview, onSaved: () => void): StepSave {
  const { showBanner } = useBanner();
  const attempt = usePayloadAttemptKey();
  const { run, isPending } = usePendingTask();
  const settle = useSettleOnChange(review.steps.length);
  const [error, setError] = useState<string | null>(null);
  const save: StepSave['save'] = (step) =>
    run(async () => {
      setError(null);
      const since = settle.markChange();
      const values = {
        work: { targetType: review.work.targetType, targetId: review.work.targetId },
        expectedSteps: review.steps.length,
        ...step,
      };
      // The save's stamp marks the Realtime echo of its billing review signal as this tab's own write.
      const result = await ownWrites
        .track(saveBillingStep({ ...values, attemptKey: attempt.keyFor(JSON.stringify(values)) }))
        .catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, SAVE_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      if (await settle.confirmChange(since))
        showBanner({ variant: 'success', message: `Abrechnungsschritt ${result.number} ist gespeichert.` });
      onSaved();
    });
  return { save, isPending, error, setError };
}

/** The new step, or why the work takes none. */
function stepState(review: BillingReview, stepSave: StepSave, savedSteps: number) {
  if (review.orders.length || review.chargingBasis)
    return {
      kind: 'ready',
      content: <StepForm key={savedSteps} review={review} stepSave={stepSave} />,
    } as const;
  // Only a job whose project's order superseded its Abrechnungsgrundlage holds steps without either.
  if (review.steps.length || review.projectOrdered)
    return {
      kind: 'ready',
      content: (
        <p className="text-sm text-muted-foreground">
          Der Auftragsumfang des Projekts hat die Abrechnungsgrundlage dieses Auftrags abgelöst. Neue Schritte
          erfasst du im Projekt; die bisherigen Schritte kannst du hier korrigieren.
        </p>
      ),
    } as const;
  return {
    kind: 'empty',
    empty: {
      title: 'Noch kein Auftragsumfang',
      reason:
        'Abgerechnet wird, was aus einem angenommenen Angebot übernommen oder als Abrechnungsgrundlage erfasst ist. Für diese Arbeit gibt es beides noch nicht.',
      action: <TextLink href={review.work.href}>Zurück zur Arbeit</TextLink>,
    },
  } as const;
}

/**
 * „Abrechnung prüfen“ of a job or project: a new step beside the facts of the
 * work, and the saved steps with their kept costs. A correction opens over the
 * step, which stays mounted with what the office typed.
 */
export function BillingReviewContent({ review }: { review: BillingReview }) {
  const { work, steps } = review;
  const [correcting, setCorrecting] = useState<BillingStep | null>(null);
  // The step form starts afresh after its own accepted save only: a step another person saved, or a
  // correction, keeps the draft, which the save checks against the refreshed quantities.
  const [savedSteps, setSavedSteps] = useState(0);
  const stepSave = useStepSave(review, () => setSavedSteps((count) => count + 1));
  const correctionSave = useStepSave(review, () => setCorrecting(null));
  const step = stepState(review, stepSave, savedSteps);
  return (
    <>
      <RecordPage
        variant="standard"
        back={{ label: 'Aufträge', href: '/auftraege' }}
        crumbs={[{ label: work.number || work.title, href: work.href }]}
        number="Abrechnung prüfen"
        state={{
          kind: 'ready',
          title: work.title,
          customer: work.number ? `Abrechnung prüfen · ${work.number}` : 'Abrechnung prüfen',
          facts: reviewFacts(review),
          main: [{ id: 'schritt', state: step }],
          history:
            step.kind === 'empty'
              ? []
              : [
                  {
                    id: 'abrechnungsschritte',
                    title: 'Abrechnungsschritte',
                    count: steps.length,
                    state: steps.length
                      ? {
                          kind: 'ready',
                          content: (
                            <StepHistory
                              steps={steps}
                              disabled={stepSave.isPending || correctionSave.isPending}
                              onCorrectIntent={lazyCorrectionDialog.preload}
                              onCorrect={(corrected) => {
                                correctionSave.setError(null);
                                setCorrecting(corrected);
                              }}
                            />
                          ),
                        }
                      : {
                          kind: 'empty',
                          empty: {
                            size: 'compact',
                            title: 'Noch kein Abrechnungsschritt gespeichert.',
                            reason: 'Von dieser Arbeit ist noch nichts abgerechnet.',
                            nextStep:
                              'Jeder gespeicherte Schritt erscheint hier; aus ihm erstellst du die Rechnung.',
                          },
                        },
                  },
                ],
        }}
      />
      {correcting && (
        <lazyCorrectionDialog.Dialog
          open
          onOpenChange={(open) => {
            if (!open) setCorrecting(null);
          }}
          steps={steps}
          step={correcting}
          stepSave={correctionSave}
        />
      )}
    </>
  );
}
