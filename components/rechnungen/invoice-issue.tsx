'use client';

import { FileCheck2, FileText, Stamp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useKeptRecordHold } from '@/components/shared/kept-record';
import type { RecordStep } from '@/components/shared/record-groups';
import { RecordRow } from '@/components/shared/record-rows';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { fileInvoiceOriginal, issueInvoice } from '@/lib/invoices/issue-actions';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import { allowancePercentOf } from '@/lib/invoices/prepayment-skonto';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const ISSUE_FAILED = INVOICE_FAILURE_MESSAGES.issue_failed ?? '';
const ORIGINAL_FAILED = INVOICE_FAILURE_MESSAGES.original_failed ?? '';

type IssuedInvoice = Pick<InvoiceDetail, 'id' | 'version' | 'kind' | 'deductions' | 'allowances'>;

/**
 * The confirmation of „Ausstellen“, or of „Freigeben“ for a draft Büro submitted: the server checks the
 * saved draft with the EN 16931 rules, gives it the next number and files its original. A draft that fails
 * the check stays a draft; `onFindings` shows why.
 */
export function useIssueConfirmation({
  invoice,
  unsaved = false,
  onFindings,
  releasing = false,
}: {
  invoice: IssuedInvoice;
  /** The editor holds changes the draft does not have yet. */
  unsaved?: boolean;
  onFindings: (findings: IssueFinding[]) => void;
  /** The Admin issues a draft Büro submitted: „Freigeben“. */
  releasing?: boolean;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [attemptKey] = useState(() => crypto.randomUUID());
  const { run } = useServerAction(issueInvoice);
  const held = useKeptRecordHold();
  // The draft's version and a Schlussrechnung's instalments and Skonto as the office saw them when it
  // opened the confirmation, not after a refresh.
  const seen = useRef<{ version: number; deductions: string[]; skonto: number | null }>({
    version: invoice.version,
    deductions: [],
    skonto: null,
  });
  return {
    onOpenChange: (open: boolean) => {
      if (open) {
        seen.current = {
          version: invoice.version,
          deductions: [...new Set(invoice.deductions.map((entry) => entry.invoiceId))],
          skonto: allowancePercentOf(invoice.allowances),
        };
      }
    },
    title: releasing ? 'Rechnung freigeben und ausstellen?' : 'Rechnung ausstellen?',
    description: unsaved
      ? 'Du hast Änderungen, die noch nicht gespeichert sind. Speichere sie zuerst, damit die Rechnung sie enthält.'
      : 'Die Rechnung erhält die nächste Rechnungsnummer und das heutige Rechnungsdatum. Danach lässt sie sich weder ändern noch löschen; ihr Original wird zehn Jahre aufbewahrt.',
    confirmLabel: releasing ? 'Freigeben' : 'Jetzt ausstellen',
    // On an earlier read of the invoice the confirmation waits and shows the retry.
    confirmDisabled: held !== null,
    children: held,
    onConfirm: async () => {
      if (unsaved) return 'Speichere zuerst deine Änderungen.';
      onFindings([]);
      const result = await run({
        invoiceId: invoice.id,
        expectedVersion: seen.current.version,
        attemptKey,
        // A Schlussrechnung deducts what the page showed, or the server asks for a reload.
        ...(invoice.kind === 'schlussrechnung' && {
          deductedInvoiceIds: seen.current.deductions,
          expectedSkontoBasisPoints: seen.current.skonto,
        }),
      }).catch(() => null);
      if (!result) return ISSUE_FAILED;
      if (!result.success) {
        if ('findings' in result) {
          onFindings(result.findings);
          return null;
        }
        return describeFailure(result, INVOICE_FAILURE_MESSAGES, ISSUE_FAILED);
      }
      showBanner({
        variant: result.originalFiled ? 'success' : 'info',
        message: result.originalFiled
          ? `Rechnung ${result.invoiceNumber} ist ausgestellt und abgelegt.`
          : `Rechnung ${result.invoiceNumber} ist ausgestellt. Der Beleg ist noch nicht abgelegt.`,
      });
      router.refresh();
      return null;
    },
  };
}

/** „Ausstellen“ of the saved draft, after its confirmation. */
export function IssueInvoiceButton(props: {
  invoice: IssuedInvoice;
  unsaved: boolean;
  onFindings: (findings: IssueFinding[], close?: Event) => void;
}) {
  // Only a completed check with findings moves focus out of the dialog, once its focus trap has closed.
  const pending = useRef<IssueFinding[]>([]);
  const confirmation = useIssueConfirmation({
    ...props,
    onFindings: (next) => {
      pending.current = next;
      if (!next.length) props.onFindings(next);
    },
  });
  return (
    <ConfirmActionDialog
      {...confirmation}
      onCloseAutoFocus={(event) => {
        if (pending.current.length) props.onFindings(pending.current, event);
        pending.current = [];
      }}
      trigger={
        <Button type="button" variant="outline" data-focus-key="invoice-original">
          <Stamp className="size-4" />
          Ausstellen
        </Button>
      }
    />
  );
}

/** What keeps the draft (or a Stornorechnung) from being issued, each with where to fix it. */
export function IssueFindings({
  findings,
  title = 'Die Rechnung besteht die Prüfung nicht und bleibt ein Entwurf. Ergänze:',
}: {
  findings: readonly IssueFinding[];
  title?: string;
}) {
  // Hidden while empty: the check found nothing that keeps the invoice from being issued.
  if (findings.length === 0) return null;
  return (
    <SectionError title={title}>
      <ul className="list-disc space-y-1 pl-5">
        {findings.map((finding) => (
          <li key={finding.label}>
            {finding.href ? <TextLink href={finding.href}>{finding.label}</TextLink> : finding.label}
          </li>
        ))}
      </ul>
    </SectionError>
  );
}

/** The saved draft as a PDF, without number and without e-invoice data. */
export const invoicePreviewHref = (invoiceId: string) => `/api/rechnungen/vorschau?rechnung=${invoiceId}`;

/** „Vorschau“ of the saved draft, in a tab of its own. */
export function InvoicePreviewLink({ invoiceId }: { invoiceId: string }) {
  return (
    <Button asChild variant="outline">
      <a href={invoicePreviewHref(invoiceId)} target="_blank" rel="noopener">
        <FileText className="size-4" />
        Vorschau
      </a>
    </Button>
  );
}

/** An issued invoice's date and its filed original. */
export function InvoiceOriginalRow({ issueDate, href }: { issueDate: string | null; href: string }) {
  return (
    <RecordRow
      kind="file"
      icon="original"
      title={`Ausgestellt am ${formatGermanDate(issueDate, { empty: '' })}.`}
      meta="Das Original ist abgelegt und wird zehn Jahre aufbewahrt."
      below={
        <TextLink href={href} data-focus-key="invoice-original">
          Original öffnen
        </TextLink>
      }
    />
  );
}

/** The next step of an issued invoice whose original is not filed yet. */
export function useOriginalStep(invoice: Pick<InvoiceDetail, 'id' | 'issueDate'>): RecordStep {
  const router = useRouter();
  const { run, isPending } = useServerAction(fileInvoiceOriginal);
  const [error, setError] = useState<string | null>(null);
  const file = async () => {
    setError(null);
    const result = await run({ invoiceId: invoice.id }).catch(() => null);
    if (result?.success) router.refresh();
    else
      setError(
        result ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, ORIGINAL_FAILED) : ORIGINAL_FAILED,
      );
  };
  return {
    title: 'Beleg ausstehend.',
    detail: `Die Rechnung ist am ${formatGermanDate(invoice.issueDate, { empty: '' })} ausgestellt, ihr Original ist aber noch nicht abgelegt. Erstelle es jetzt; Nummer und Inhalt bleiben gleich.`,
    action: {
      id: 'file-original',
      focusKey: 'invoice-original',
      label: 'Beleg erstellen',
      icon: FileCheck2,
      pending: isPending,
      onClick: () => void file(),
    },
    feedback: <ErrorText>{error}</ErrorText>,
  };
}
