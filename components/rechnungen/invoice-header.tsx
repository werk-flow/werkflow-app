'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { deleteInvoiceDraft } from '@/lib/invoices/actions';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const DELETE_FAILED = INVOICE_FAILURE_MESSAGES.delete_failed ?? '';

/** „Entwurf löschen“: a draft has no number, so it leaves no gap; its history stays. */
export function DeleteInvoiceDraftDialog({
  invoice,
  open,
  onOpenChange,
}: {
  invoice: InvoiceDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [attemptKey] = useState(() => crypto.randomUUID());
  const { run: runDelete } = useServerAction(deleteInvoiceDraft);
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Entwurf für „${invoice.client.name}“ löschen?`}
      description="Der Entwurf und seine Positionen werden gelöscht. Das lässt sich nicht rückgängig machen."
      confirmLabel="Endgültig löschen"
      variant="destructive"
      onConfirm={async () => {
        const result = await runDelete({
          invoiceId: invoice.id,
          expectedVersion: invoice.version,
          attemptKey,
        }).catch(() => null);
        if (!result?.success) {
          return result
            ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, DELETE_FAILED)
            : DELETE_FAILED;
        }
        router.push(`/rechnungen?deleted_invoice=${encodeURIComponent(invoice.client.name)}`);
        return null;
      }}
    />
  );
}
