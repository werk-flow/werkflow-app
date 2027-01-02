'use client';

import { Ban, FilePenLine } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { useRecordNavigation } from '@/components/shared/record-navigation';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { cancelInvoice } from '@/lib/invoices/cancel-actions';
import { CANCELLATION_REASON_MAX_LENGTH, cancellationReasonProblem } from '@/lib/invoices/cancel-model';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import { invoiceDraftTitle, type InvoiceKind } from '@/lib/invoices/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { IssueFindings } from './invoice-issue';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const CANCEL_FAILED = INVOICE_FAILURE_MESSAGES.cancel_failed ?? '';
const REASON_FIELD_ID = 'invoice-cancel-reason';

export const CANCEL_MODES = {
  cancel: {
    label: 'Stornieren',
    icon: Ban,
    title: (number: string) => `Rechnung ${number} stornieren?`,
    description:
      'Eine Stornorechnung mit der nächsten Rechnungsnummer hebt alle Beträge auf. Die Rechnung selbst bleibt unverändert erhalten und gilt danach als storniert. Das lässt sich nicht rückgängig machen.',
    submit: 'Stornorechnung ausstellen',
  },
  correct: {
    label: 'Korrigieren',
    icon: FilePenLine,
    title: (number: string) => `Rechnung ${number} korrigieren?`,
    description:
      'Eine ausgestellte Rechnung lässt sich nicht ändern. Sie wird mit einer Stornorechnung storniert, und du erhältst einen neuen Entwurf mit ihren Positionen, den du anpasst und neu ausstellst. Die Rechnung selbst bleibt unverändert erhalten.',
    submit: 'Stornieren und Entwurf anlegen',
  },
} as const;

export type CancelMode = keyof typeof CANCEL_MODES;

type CancelDialogProps = {
  invoice: { id: string; invoiceNumber: string; kind: InvoiceKind };
  mode: CancelMode;
  /** The invoice page's one key: a retry after closing or switching the mode still names the first request. */
  attemptKey: string;
  onClose: () => void;
};

/** The reason, its error after a first press, and the cancel with its banner and next page. */
function useCancelInvoice({ invoice, mode, attemptKey, onClose }: CancelDialogProps) {
  const router = useRouter();
  const remember = useRecordNavigation();
  const { showBanner } = useBanner();
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const { run, isPending } = usePendingTask();
  const reasonError = cancellationReasonProblem(reason) ?? undefined;

  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField({ [REASON_FIELD_ID]: reasonError })) return;
    setError(null);
    setFindings([]);
    void run(async () => {
      const result = await cancelInvoice({
        invoiceId: invoice.id,
        attemptKey,
        reason: reason.trim(),
        correct: mode === 'correct',
      }).catch(() => null);
      if (!result) {
        setError(CANCEL_FAILED);
        return;
      }
      if (!result.success) {
        if ('stornoId' in result) {
          onClose();
          showBanner({
            variant: 'error',
            message:
              'Die Stornorechnung wurde mit deinen ersten Angaben ausgestellt. Deine Änderungen wurden nicht übernommen.',
            actionLabel: 'Stornorechnung öffnen',
            onAction: () => router.push(`/rechnungen/${result.stornoId}`),
          });
          return;
        }
        if ('findings' in result) setFindings(result.findings);
        else setError(describeFailure(result.error, INVOICE_FAILURE_MESSAGES, CANCEL_FAILED));
        return;
      }
      const filed = result.originalFiled
        ? 'ausgestellt und abgelegt'
        : 'ausgestellt, ihr Beleg ist noch nicht abgelegt';
      showBanner({
        variant: result.originalFiled ? 'success' : 'info',
        message: `Rechnung ${invoice.invoiceNumber} ist storniert. Stornorechnung ${result.stornoNumber} ist ${filed}.`,
      });
      // The action's response already renders this page Storniert, so Back from the draft shows it so,
      // without a pending dialog.
      onClose();
      if (result.correctionId) {
        const href = `/rechnungen/${result.correctionId}`;
        remember?.(href, invoiceDraftTitle(invoice.kind), 'form');
        router.push(href);
      }
    });
  };
  return {
    reason,
    setReason,
    reasonError: attempted ? reasonError : undefined,
    error,
    findings,
    isPending,
    submit,
  };
}

/**
 * „Stornieren“ or „Korrigieren“ an issued invoice: the reason is required and
 * printed on the Stornorechnung. Korrigieren opens the new draft.
 */
export function CancelInvoiceDialog(props: CancelDialogProps) {
  const { invoice, mode, onClose } = props;
  const copy = CANCEL_MODES[mode];
  const { reason, setReason, reasonError, error, findings, isPending, submit } = useCancelInvoice(props);
  const guard = useKeptRecordGuard(submit);

  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && onClose()}
      title={copy.title(invoice.invoiceNumber)}
      description={copy.description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: guard.onWrite,
          submit: {
            label: copy.submit,
            ...(mode === 'cancel' && { variant: 'destructive' }),
            pending: isPending,
          },
          feedback: guard.feedback,
          error,
          sections: [
            {
              fields: (
                <>
                  <Field
                    density="form"
                    label="Grund der Stornierung"
                    htmlFor={REASON_FIELD_ID}
                    required
                    description="Steht auf der Stornorechnung."
                    error={reasonError}
                  >
                    <Textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={CANCELLATION_REASON_MAX_LENGTH}
                      placeholder="z. B. falsche Menge abgerechnet"
                      required
                    />
                  </Field>
                  <IssueFindings
                    findings={findings}
                    title="Die Stornorechnung besteht die Prüfung nicht; nichts wurde storniert. Ergänze:"
                  />
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
