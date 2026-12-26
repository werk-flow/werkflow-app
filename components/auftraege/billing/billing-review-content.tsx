'use client';

import { ReceiptText } from 'lucide-react';
import { useState } from 'react';

import { useInvoiceFromStep } from '@/components/rechnungen/invoice-from-step-button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { RecordPage } from '@/components/shared/record-page';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { useBanner } from '@/components/ui/banner';
import { ErrorText } from '@/components/ui/error-text';
import { TextLink } from '@/components/ui/text-link';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoicedBillingReview, InvoicedBillingStep } from '@/lib/invoices/billing-step-lines';
import { saveBillingStep } from '@/lib/orders/billing-actions';
import type { BillingReview, BillingStep } from '@/lib/orders/billing-types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { reviewFacts } from './billing-review-facts';
import { BillingReadRegion, type ReviewRead } from './billing-row';
import { StepForm, type StepSave, type StepValues } from './billing-step-form';
import { stepAnchor, StepHistory } from './billing-step-history';

// Few visits correct a step, so its form downloads on the button's intent.
const lazyCorrectionDialog = lazyDialog(() =>
  import('./billing-correction-dialog').then((mod) => mod.CorrectionDialog),
);

const SAVE_FAILED = 'Der Schritt konnte nicht gespeichert werden. Versuche es erneut.';
const SAVE_UNCLEAR =
  'Ob der Schritt gespeichert ist, ist unklar. Versuche es erneut: Doppelt gespeichert wird er nicht.';
/**
 * The step may be saved: the call to the database broke, not its transaction. After an unclear press
 * the same holds for a failed read, which tells nothing of that press.
 */
const UNCLEAR_CODES: ReadonlySet<string> = new Set(['save_failed', 'unexpected_error']);
/** The refusals of a save: this press saved nothing, an earlier one under its key still may. */
const REFUSAL_MESSAGES: Readonly<Record<string, string>> = {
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

/** A press that named no saved step. The next one keeps its key. */
type OpenPress = {
  key: string;
  /** What the office had typed. */
  typed: string;
  step: StepValues;
  /** The presses under this key did not all ask for the same. */
  changed: boolean;
  /** A later press was refused, so `repeat` sends nothing old again. */
  refused: boolean;
  /** This press or an earlier one under the key may have saved the step. */
  unclear: boolean;
};

/** What a press asks to save, row by row, prefilled ones included. */
const rowsOf = ({ positions, correction }: StepValues) =>
  [...positions, ...(correction?.handBack ?? [])].map((row) => JSON.stringify(row));

/**
 * Whether a press asks for something else than the one before it. A row that
 * only left because the saved step used it up is no change: the office typed
 * the same.
 */
function asksForOther(press: Pick<OpenPress, 'typed' | 'step'>, before: OpenPress): boolean {
  const [now, then] = [rowsOf(press.step), rowsOf(before.step)];
  return (
    now.some((row) => !then.includes(row)) ||
    (press.typed !== before.typed && then.some((row) => !now.includes(row)))
  );
}

/**
 * Saves one step. After a lost answer the step may be saved or still on its
 * way, so every press keeps the key until the server names the saved step:
 * whatever a refresh brought, the office typed or a later press was refused
 * for, the key saves at most one step. Which of several different presses it
 * was, only the saved step tells, so the page points there and the form starts
 * afresh: kept entries could bill the same again. The form stays pending until
 * the page shows the step; one it does not show in time is `unseen`, and until
 * it is there the page saves nothing. The save lives above the forms, which
 * leave with the saved step, so its banner outlives them.
 */
function useStepSave(review: BillingReview, onSaved: () => void): StepSave & { unseen: number | null } {
  const { showBanner } = useBanner();
  const [open, setOpen] = useState<OpenPress | null>(null);
  const [saved, setSaved] = useState<{ stepId: string; number: number } | null>(null);
  const { run, isPending } = usePendingTask();
  const settle = useSettleOnChange(review.steps.length);
  const [error, setError] = useState<string | null>(null);
  const save: StepSave['save'] = (input, values) =>
    run(async () => {
      setError(null);
      const since = settle.markChange();
      const typed = JSON.stringify(input);
      const step = { expectedSteps: review.steps.length, ...values };
      const key = open?.key ?? crypto.randomUUID();
      const changed = open !== null && (open.changed || asksForOther({ typed, step }, open));
      // The save's stamp marks the Realtime echo of its billing review signal as this tab's own write.
      const result = await ownWrites
        .track(
          saveBillingStep({
            work: { targetType: review.work.targetType, targetId: review.work.targetId },
            ...step,
            attemptKey: key,
          }),
        )
        .catch(() => null);
      if (!result?.success) {
        const isRefused = result !== null && result.error in REFUSAL_MESSAGES;
        const isBroken = !result || UNCLEAR_CODES.has(result.error);
        const unclear = isBroken || (open?.unclear ?? false);
        setOpen(
          isRefused
            ? open && { ...open, refused: true }
            : { key, typed, step, changed, refused: false, unclear },
        );
        setError(
          isBroken || (unclear && result.error === 'load_failed')
            ? SAVE_UNCLEAR
            : describeFailure(result.error, REFUSAL_MESSAGES, SAVE_FAILED),
        );
        return;
      }
      setOpen(null);
      setSaved(result);
      // After a lost answer a refresh may have brought the step before this one.
      const shown =
        review.steps.some(({ id }) => id === result.stepId) || (await settle.confirmChange(since));
      // Only a step this press saved returns its signal: here an earlier press had saved one.
      if (changed && !result.signalId)
        showBanner({
          variant: 'error',
          message: `Schritt ${result.number} ist schon gespeichert, vielleicht ohne deine letzte Änderung. Prüfe ihn unter „Abrechnungsschritte“ und erfasse nur, was dort fehlt.`,
        });
      else if (shown)
        showBanner({ variant: 'success', message: `Abrechnungsschritt ${result.number} ist gespeichert.` });
      onSaved();
    });
  const repeat: StepSave['repeat'] = (input) => {
    if (!open || open.refused || open.typed !== JSON.stringify(input)) return false;
    void save(input, open.step);
    return true;
  };
  const isShown = !saved || review.steps.some(({ id }) => id === saved.stepId);
  return { save, repeat, isPending, error, setError, unseen: isShown || isPending ? null : saved.number };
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

/** The read without a step the server names as saved: nothing saves beside a step the office cannot see. */
const withoutStep = (read: ReviewRead, number: number): ReviewRead => ({
  ...read,
  stale: true,
  notice: `Schritt ${number} ist schon gespeichert, aber hier noch nicht zu sehen. Lade die Seite neu, bevor du weiter erfasst.`,
});

/** The new step's region: while the read is stale it keeps its content, inert, beside the retry. */
function withRead(state: Exclude<RegionState, { kind: 'loading' }>, read: ReviewRead): RegionState {
  if (state.kind !== 'ready' && !read.stale) return state;
  return {
    kind: 'ready',
    content: (
      <BillingReadRegion read={read}>
        <RegionContent state={state} />
      </BillingReadRegion>
    ),
  };
}

/** The newest step with something to bill that is on no invoice; its own button drafts it. */
function nextInvoice(steps: readonly InvoicedBillingStep[]) {
  const step = steps.findLast(
    ({ draftKinds, invoices }) => draftKinds.includes('rechnung') && !invoices.length,
  );
  return (
    step &&
    ({
      title: `Nächster Schritt: Rechnung aus Schritt ${step.number} erstellen`,
      detail: 'Er steht noch auf keiner Rechnung.',
      action: {
        id: 'schritt-ohne-rechnung',
        label: `Zu Schritt ${step.number}`,
        icon: ReceiptText,
        href: `#${stepAnchor(step)}`,
        // „Schritt speichern“ is the page's filled button.
        outline: true,
      },
    } as const)
  );
}

/** The one Schlussrechnung of the work, while a draft still takes a position. */
function useFinalInvoice({ finalInvoiceStepId: stepId, steps }: InvoicedBillingReview, disabled: boolean) {
  const { create, forget, attempted, hydrated, isPending, error } = useInvoiceFromStep();
  const drafted = steps.flatMap(({ invoices }) =>
    invoices.filter(({ kind }) => kind === 'schlussrechnung').map(({ invoiceId }) => invoiceId),
  );
  const [draftedAtPress, setDraftedAtPress] = useState(drafted);
  // A lost answer's draft arrived with a refresh: the next press starts anew. Another step's new
  // positions may keep the button there meanwhile.
  const arrived = !stepId || drafted.some((id) => !draftedAtPress.includes(id));
  if (arrived && attempted && !isPending) forget();
  const action = stepId && {
    label: 'Schlussrechnung über alle Schritte',
    icon: ReceiptText,
    outline: true as const,
    pending: isPending,
    disabled: disabled || !hydrated,
    onClick: () => {
      setDraftedAtPress(drafted);
      create(stepId, 'schlussrechnung');
    },
  };
  return { action, error };
}

const NO_STEPS = {
  kind: 'empty',
  empty: {
    size: 'compact',
    title: 'Noch kein Abrechnungsschritt gespeichert.',
    reason: 'Von dieser Arbeit ist noch nichts abgerechnet.',
    nextStep: 'Jeder gespeicherte Schritt erscheint hier; aus ihm erstellst du die Rechnung.',
  },
} as const;

/**
 * „Abrechnung prüfen“ of a job or project: a new step beside the facts of the
 * work, and the saved steps with their kept costs. A correction opens over the
 * step, which stays mounted with what the office typed.
 */
export function BillingReviewContent({
  review,
  read: routeRead,
}: {
  review: InvoicedBillingReview;
  read: ReviewRead;
}) {
  const { work, steps } = review;
  const [correcting, setCorrecting] = useState<BillingStep | null>(null);
  // The step form starts afresh after its own accepted save only: a step another person saved, or a
  // correction, keeps the draft, which the save checks against the refreshed quantities.
  const [savedSteps, setSavedSteps] = useState(0);
  const stepSave = useStepSave(review, () => setSavedSteps((count) => count + 1));
  const correctionSave = useStepSave(review, () => setCorrecting(null));
  const unseen = stepSave.unseen ?? correctionSave.unseen;
  const read = unseen === null ? routeRead : withoutStep(routeRead, unseen);
  const step = stepState(review, stepSave, savedSteps);
  const next = nextInvoice(steps);
  // A running save or an outdated page holds every write of a saved step.
  const held = read.stale || stepSave.isPending || correctionSave.isPending;
  const finalInvoice = useFinalInvoice(review, held);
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
          ...(next && { next }),
          main: [{ id: 'schritt', state: withRead(step, read) }],
          history:
            step.kind === 'empty'
              ? []
              : [
                  {
                    id: 'abrechnungsschritte',
                    title: 'Abrechnungsschritte',
                    count: steps.length,
                    ...(finalInvoice.action && { action: finalInvoice.action }),
                    state: steps.length
                      ? {
                          kind: 'ready',
                          content: (
                            <>
                              <ErrorText>{finalInvoice.error}</ErrorText>
                              <StepHistory
                                steps={steps}
                                disabled={held}
                                onCorrectIntent={lazyCorrectionDialog.preload}
                                onCorrect={(corrected) => {
                                  correctionSave.setError(null);
                                  setCorrecting(corrected);
                                }}
                              />
                            </>
                          ),
                        }
                      : NO_STEPS,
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
          read={read}
        />
      )}
    </>
  );
}
