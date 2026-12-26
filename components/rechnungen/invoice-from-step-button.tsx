'use client';

import { ChevronDown, ReceiptText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ErrorText } from '@/components/ui/error-text';
import { useHydrated } from '@/hooks/use-hydrated';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createInvoiceDraftFromStep } from '@/lib/invoices/billing-step-actions';
import type { OwnStepInvoiceKind, StepInvoiceKind } from '@/lib/invoices/billing-step-lines';

const CREATE_FAILED = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';

/** The German sentence of each refusal of createInvoiceDraftFromStep. */
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  billing_step_not_found: 'Diesen Abrechnungsschritt gibt es nicht mehr. Lade die Seite neu.',
  billing_changed: 'Die abrechenbaren Positionen haben sich inzwischen geändert. Versuche es erneut.',
  billing_step_not_billable: 'In diesem Schritt ist nichts als abrechenbar übergeben.',
  billing_position_invoiced:
    'Diese Positionen stehen schon auf einer anderen Rechnung, auch ein Entwurf zählt. Entferne sie dort, wenn sie hierher gehören.',
  invoice_too_many_lines:
    'Eine Rechnung nimmt höchstens 500 Positionen auf. Fasse Positionen zusammen und lege die Rechnung unter „Rechnungen“ von Hand an.',
  billing_position_not_found: 'Die Positionen haben sich inzwischen geändert. Lade die Seite neu.',
  billing_position_unsupported:
    'Eine Position hat eine Einheit, einen Steuersatz oder einen Betrag, den eine Rechnung nicht übernimmt.',
  work_without_client: 'Der Auftrag hat keinen Kunden. Trage zuerst einen Kunden ein.',
  client_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her.',
  save_failed: CREATE_FAILED,
};

const CHOICES: ReadonlyArray<{ kind: OwnStepInvoiceKind; label: string }> = [
  { kind: 'rechnung', label: 'Rechnung aus diesem Schritt' },
  { kind: 'abschlagsrechnung', label: 'Abschlagsrechnung aus diesem Schritt' },
];

/**
 * Drafts an invoice from a saved billing step and opens it on its own page. A
 * press repeated after a lost answer sends the same key and opens the first draft.
 */
export function useInvoiceFromStep() {
  // A press before hydration would run nothing.
  const hydrated = useHydrated();
  const router = useRouter();
  const [attempt, setAttempt] = useState<{ kind: StepInvoiceKind; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();

  const create = (stepId: string, kind: StepInvoiceKind) => {
    // Another kind is another press; the same kind again repeats the last one.
    const attemptKey = attempt?.kind === kind ? attempt.key : crypto.randomUUID();
    setAttempt({ kind, key: attemptKey });
    void run(async () => {
      setError(null);
      const result = await createInvoiceDraftFromStep({ stepId, kind, attemptKey }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, FAILURE_MESSAGES, CREATE_FAILED) : CREATE_FAILED);
        return;
      }
      // The draft opened: a press on the page Back shows is a new one.
      setAttempt(null);
      router.push(`/rechnungen/${result.invoiceId}`);
      return untilPageLeaves();
    });
  };
  /** For a button that stays mounted: once its invoice exists, neither the failure nor the key still holds. */
  const forget = () => {
    setAttempt(null);
    setError(null);
  };
  return { create, forget, hydrated, isPending, error, attempted: attempt !== null };
}

/**
 * „Rechnung erstellen“ on a saved billing step: a plain Rechnung or an
 * Abschlagsrechnung of the step's billable positions, each while a draft still
 * takes one (`kinds`). The Schlussrechnung bills every step and stands beside
 * their heading.
 */
export function InvoiceFromStepButton({
  stepId,
  kinds,
  disabled,
}: {
  stepId: string;
  kinds: readonly OwnStepInvoiceKind[];
  disabled: boolean;
}) {
  const { create, hydrated, isPending, error } = useInvoiceFromStep();
  return (
    // Beside a step's other actions, at the end of its header row.
    <div className="ml-auto flex flex-col items-end gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={disabled || !hydrated}
            pending={isPending}
          >
            <ReceiptText className="size-4" />
            Rechnung erstellen
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {CHOICES.filter(({ kind }) => kinds.includes(kind)).map((choice) => (
            <DropdownMenuItem
              key={choice.kind}
              disabled={disabled}
              onSelect={() => create(stepId, choice.kind)}
            >
              {choice.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ErrorText className="max-w-xs text-right">{error}</ErrorText>
    </div>
  );
}
