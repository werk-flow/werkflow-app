'use client';

import { ReceiptText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useHydrated } from '@/hooks/use-hydrated';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@/lib/action-messages';
import { createInvoiceFromWork } from '@/lib/orders/billing-actions';
import type { BillingWork } from '@/lib/orders/billing-types';

const CREATE_FAILED = 'Die Rechnung konnte nicht erstellt werden. Versuche es erneut.';

/** The German sentence of each refusal of createInvoiceFromWork. */
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  nothing_to_bill:
    'Es ist nichts mehr offen, das du abrechnen kannst. Die Schritte siehst du unter „Abrechnung prüfen“.',
  billing_price_missing: 'Für eine offene Position fehlt ein Preis. Trag ihn unter „Abrechnung prüfen“ ein.',
  billing_changed: 'Gerade wurde ein anderer Abrechnungsschritt gespeichert. Versuche es erneut.',
  time_changed: 'Gerade wurde Zeit erfasst oder korrigiert. Versuche es erneut.',
  quantity_exceeds_remaining: 'Inzwischen hat sich geändert, was offen ist. Versuche es erneut.',
  source_not_found: 'Inzwischen hat sich geändert, was offen ist. Versuche es erneut.',
  work_without_order: 'Diese Arbeit hat keinen Auftragsumfang.',
  work_not_found: 'Diese Arbeit gibt es nicht mehr.',
  save_failed: CREATE_FAILED,
};

/**
 * „Alles Offene abrechnen“ on a job or project with an order: one billing
 * step of everything that remains, then its draft Rechnung, which opens on its
 * own page. Its label differs from the header's „Rechnung erstellen“, which
 * opens an empty draft. When only the draft fails, the step stays; the office drafts it under
 * „Abrechnung prüfen“ or presses again. A press repeated after a lost answer
 * sends the same keys and opens the first step and draft.
 */
export function InvoiceFromWorkButton({ work }: { work: BillingWork }) {
  // A press before hydration would run no action.
  const hydrated = useHydrated();
  const router = useRouter();
  const [keys] = useState(() => ({ step: crypto.randomUUID(), draft: crypto.randomUUID() }));
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();

  /** The sentence of a failed press; the step a failed draft leaves stays and is named. */
  const failureOf = (result: Awaited<ReturnType<typeof createInvoiceFromWork>> | null): string => {
    if (!result || result.success) return CREATE_FAILED;
    if (result.error === 'invoice_not_created' && 'stepNumber' in result)
      return `Abrechnungsschritt ${result.stepNumber} ist gespeichert, die Rechnung aber noch nicht. Versuche es erneut oder erstelle sie unter „Abrechnung prüfen“ aus dem Schritt.`;
    return describeFailure(result.error, FAILURE_MESSAGES, CREATE_FAILED);
  };

  const create = () =>
    void run(async () => {
      setError(null);
      const result = await createInvoiceFromWork({
        work: { targetType: work.targetType, targetId: work.targetId },
        stepAttemptKey: keys.step,
        draftAttemptKey: keys.draft,
      }).catch(() => null);
      if (!result?.success) {
        setError(failureOf(result));
        return;
      }
      router.push(`/rechnungen/${result.invoiceId}`);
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
