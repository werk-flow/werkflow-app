'use client';

import { ChevronDown, ReceiptText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useRecordNavigation } from '@/components/shared/record-navigation';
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
import type { OwnStepInvoiceKind, StepInvoice, StepInvoiceKind } from '@/lib/invoices/billing-step-lines';
import { invoiceDraftTitle } from '@/lib/invoices/types';

const CREATE_FAILED = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';

/** The German sentence of each refusal of createInvoiceDraftFromStep. */
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  billing_step_not_found: 'Diesen Abrechnungsschritt gibt es nicht mehr. Lade die Seite neu.',
  billing_changed: 'Die abrechenbaren Positionen haben sich inzwischen geändert. Versuche es erneut.',
  billing_step_not_billable: 'In diesem Schritt ist nichts als abrechenbar übergeben.',
  billing_position_invoiced:
    'Diese Positionen stehen schon auf einer anderen Rechnung, auch ein Entwurf zählt. Entferne sie dort, wenn sie hierher gehören.',
  invoice_final_issued:
    'Für diesen Auftrag oder dieses Projekt steht schon eine Schlussrechnung. Erstelle aus dem Schritt eine normale Rechnung oder storniere zuerst die Schlussrechnung.',
  invoice_too_many_lines:
    'Eine Rechnung nimmt höchstens 500 Positionen auf. Fasse Positionen zusammen und lege die Rechnung unter „Rechnungen“ von Hand an.',
  billing_position_not_found: 'Die Positionen haben sich inzwischen geändert. Lade die Seite neu.',
  billing_position_unsupported:
    'Eine Position hat eine Einheit, einen Steuersatz oder einen Betrag, den eine Rechnung nicht übernimmt.',
  work_without_client: 'Der Auftrag hat keinen Kunden. Trage zuerst einen Kunden ein.',
  client_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her.',
  save_failed: CREATE_FAILED,
};

/** `alone` names the button when no other kind is left to choose from. */
const CHOICES: ReadonlyArray<{ kind: OwnStepInvoiceKind; label: string; alone: string }> = [
  { kind: 'rechnung', label: 'Rechnung aus diesem Schritt', alone: 'Rechnung erstellen' },
  {
    kind: 'abschlagsrechnung',
    label: 'Abschlagsrechnung aus diesem Schritt',
    alone: 'Abschlagsrechnung erstellen',
  },
];

/**
 * Drafts an invoice from a saved billing step and opens it on its own page. A
 * press repeated after a lost answer sends the same key and opens the first draft.
 * Once that draft shows among `invoices`, or no draft of its kind is offered any
 * more (`kinds`), neither the failure nor the key still holds.
 */
export function useInvoiceFromStep(kinds: readonly StepInvoiceKind[], invoices: readonly StepInvoice[]) {
  // A press before hydration would run nothing.
  const hydrated = useHydrated();
  const router = useRouter();
  const remember = useRecordNavigation();
  const [attempt, setAttempt] = useState<{
    kind: StepInvoiceKind;
    key: string;
    /** The invoices from before the press. */
    earlier: readonly string[];
    /** Its invoice was there, also when it was deleted before the press had its answer. */
    arrived?: true;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const arrived =
    attempt &&
    (attempt.arrived ||
      invoices.some(({ kind, invoiceId }) => kind === attempt.kind && !attempt.earlier.includes(invoiceId)));
  if (attempt && !isPending && (arrived || !kinds.includes(attempt.kind))) {
    setAttempt(null);
    setError(null);
  } else if (arrived && !attempt.arrived) setAttempt({ ...attempt, arrived });

  const create = (stepId: string, kind: StepInvoiceKind) => {
    // Another kind is another press; the same kind again repeats the last one.
    const press =
      attempt?.kind === kind
        ? attempt
        : { kind, key: crypto.randomUUID(), earlier: invoices.map(({ invoiceId }) => invoiceId) };
    setAttempt(press);
    void run(async () => {
      setError(null);
      const result = await createInvoiceDraftFromStep({ stepId, kind, attemptKey: press.key }).catch(
        () => null,
      );
      if (!result?.success) {
        setError(result ? describeFailure(result.error, FAILURE_MESSAGES, CREATE_FAILED) : CREATE_FAILED);
        return;
      }
      // The draft opened: a press on the page Back shows is a new one.
      setAttempt(null);
      const href = `/rechnungen/${result.invoiceId}`;
      remember?.(href, invoiceDraftTitle(kind), 'form');
      router.push(href);
      return untilPageLeaves();
    });
  };
  return { create, hydrated, isPending, error };
}

/**
 * „Rechnung erstellen“ on a saved billing step: a plain Rechnung or an
 * Abschlagsrechnung of the step's billable positions, each while a draft still
 * takes one (`kinds`); the only kind left needs no menu. The Schlussrechnung
 * bills every step and stands beside their heading.
 */
export function InvoiceFromStepButton({
  stepId,
  kinds,
  invoices,
  disabled,
}: {
  stepId: string;
  kinds: readonly OwnStepInvoiceKind[];
  /** The invoices the step stands on. */
  invoices: readonly StepInvoice[];
  disabled: boolean;
}) {
  const { create, hydrated, isPending, error } = useInvoiceFromStep(kinds, invoices);
  const choices = CHOICES.filter(({ kind }) => kinds.includes(kind));
  const only = choices.length === 1 ? choices[0] : undefined;
  const button = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1.5"
      disabled={disabled || !hydrated}
      pending={isPending}
      onClick={only && (() => create(stepId, only.kind))}
    >
      <ReceiptText className="size-4" />
      {only ? only.alone : 'Rechnung erstellen'}
      {!only && <ChevronDown className="size-4" />}
    </Button>
  );
  return (
    // Beside a step's other actions, at the end of its header row.
    <div className="ml-auto flex flex-col items-end gap-1">
      {only ? (
        button
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {choices.map((choice) => (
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
      )}
      <ErrorText className="max-w-xs text-right">{error}</ErrorText>
    </div>
  );
}
