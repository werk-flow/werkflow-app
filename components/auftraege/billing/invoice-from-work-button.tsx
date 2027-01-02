'use client';

import { ReceiptText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useRecordNavigation } from '@/components/shared/record-navigation';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useHydrated } from '@/hooks/use-hydrated';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createInvoiceDraftFromStep } from '@/lib/invoices/billing-step-actions';
import { saveRemainingBillingStep } from '@/lib/orders/billing-actions';
import type { BillingReview, BillingWork } from '@/lib/orders/billing-types';
import { omissionNotice } from './omission-notice';

const CREATE_FAILED = 'Die Rechnung konnte nicht erstellt werden. Versuche es erneut.';

// The write may have committed before its response failed.
const AMBIGUOUS_DRAFT_FAILURES: ReadonlySet<string> = new Set(['unexpected_error', 'save_failed']);

/** The German sentence of each refusal of saveRemainingBillingStep. */
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  nothing_to_bill:
    'Es ist nichts mehr offen, das du abrechnen kannst. Eine schon angelegte Rechnung findest du unter „Rechnungen“, einen Schritt ohne Rechnung unter „Abrechnung prüfen“.',
  billing_price_missing: 'Für eine offene Position fehlt ein Preis. Trag ihn unter „Abrechnung prüfen“ ein.',
  billing_needs_review:
    'Eine offene Position musst du selbst entscheiden. Prüfe sie unter „Abrechnung prüfen“.',
  billing_changed: 'Gerade wurde ein anderer Abrechnungsschritt gespeichert. Versuche es erneut.',
  time_changed: 'Gerade wurde Zeit erfasst oder korrigiert. Versuche es erneut.',
  quantity_exceeds_remaining: 'Inzwischen hat sich geändert, was offen ist. Versuche es erneut.',
  source_not_found: 'Inzwischen hat sich geändert, was offen ist. Versuche es erneut.',
  work_without_order: 'Diese Arbeit hat weder einen Auftragsumfang noch eine Abrechnungsgrundlage.',
  basis_changed: 'Gerade wurde die Abrechnungsgrundlage geändert. Versuche es erneut.',
  work_not_found: 'Diese Arbeit gibt es nicht mehr.',
  save_failed: CREATE_FAILED,
};

/**
 * The sentence of a failed draft: the step stays, and the review page drafts it
 * from the step once the reason is fixed. A lost answer may have created the
 * draft, so the same press opens it.
 */
function draftFailed(stepNumber: number, error: string | null): string {
  const saved = `Abrechnungsschritt ${stepNumber} ist gespeichert.`;
  if (error === null || AMBIGUOUS_DRAFT_FAILURES.has(error))
    return `${saved} Ob die Rechnung angelegt wurde, ist unklar. Versuche es erneut.`;
  const reasons: Readonly<Record<string, string>> = {
    work_without_client:
      'Der Auftrag hat keinen Kunden. Trag zuerst einen Kunden ein, dann versuche es erneut.',
    client_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her, dann versuche es erneut.',
    billing_position_invoiced:
      'Seine Positionen stehen schon auf einer anderen Rechnung, auch ein Entwurf zählt. Prüfe sie unter „Rechnungen“.',
    invoice_too_many_lines:
      'Eine Rechnung nimmt höchstens 500 Positionen auf. Lege die Rechnung unter „Rechnungen“ von Hand an.',
  };
  return `${saved} ${
    reasons[error] ??
    'Die Rechnung konnte nicht angelegt werden. Versuche es erneut oder erstelle sie unter „Abrechnung prüfen“ aus dem Schritt.'
  }`;
}

function newAttempt(): { step: string; draft: string; omittedTime: BillingReview['omittedTime'] } {
  return { step: crypto.randomUUID(), draft: crypto.randomUUID(), omittedTime: null };
}

/**
 * „Alles Offene abrechnen“ on a job or project with an order, in two calls:
 * one billing step of everything that remains, then E2c's draft Rechnung of
 * that step, which opens on its own page. Its label differs from the header's
 * „Rechnung erstellen“, which opens an empty draft. When only the draft fails,
 * the step stays; the office presses again or drafts it under „Abrechnung
 * prüfen“. Each press sends the same two keys until a draft opens, so a press
 * repeated after a lost answer opens the first step and draft. After that, a
 * press on the page Back shows is a new one, as after a reload.
 */
export function InvoiceFromWorkButton({ work }: { work: BillingWork }) {
  // A press before hydration would run no action.
  const hydrated = useHydrated();
  const router = useRouter();
  const remember = useRecordNavigation();
  const { showBanner } = useBanner();
  const [attempt, setAttempt] = useState(newAttempt);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();

  const create = () =>
    void run(async () => {
      setError(null);
      const step = await saveRemainingBillingStep({
        work: { targetType: work.targetType, targetId: work.targetId },
        attemptKey: attempt.step,
      }).catch(() => null);
      if (!step?.success) {
        setError(step ? describeFailure(step.error, FAILURE_MESSAGES, CREATE_FAILED) : CREATE_FAILED);
        return;
      }
      const draft = await createInvoiceDraftFromStep({
        stepId: step.stepId,
        kind: 'rechnung',
        attemptKey: attempt.draft,
      }).catch(() => null);
      // A repeated step key returns the saved step without reading the review again.
      const omittedTime = step.omittedTime ?? attempt.omittedTime;
      if (!draft?.success) {
        if (step.omittedTime) setAttempt({ ...attempt, omittedTime });
        setError(draftFailed(step.number, draft?.error ?? null));
        return;
      }
      setAttempt(newAttempt());
      const page = `/rechnungen/${draft.invoiceId}`;
      if (omittedTime) {
        showBanner({
          variant: 'info',
          page,
          autoDismissMs: null,
          ...omissionNotice(omittedTime, 'in dieser Rechnung'),
          onAction: () => router.push(omittedTime.href),
        });
      }
      remember?.(page, 'Rechnungsentwurf', 'form');
      router.push(page);
      return untilPageLeaves();
    });

  // In the section header's wrapping row: the failure takes a row of its own below it.
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        disabled={!hydrated}
        pending={isPending}
        onClick={create}
      >
        <ReceiptText className="size-4" />
        Alles Offene abrechnen
      </Button>
      <ErrorText className="basis-full">{error}</ErrorText>
    </>
  );
}
