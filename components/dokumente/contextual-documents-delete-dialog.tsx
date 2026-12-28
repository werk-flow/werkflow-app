'use client';

import type { ReactElement } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import type { OrganizationDocument } from '@/lib/documents/types';
import { getDeleteDescription } from './contextual-documents-context';
import { useStaleRecordGuard, type RetryStale } from './stale-record-guard';

type ContextualDocumentsDeleteDialogProps = {
  /** The document to move to the trash; null while the dialog is closed. */
  target: OrganizationDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Moves the document to the trash; its row shows the running step and a failure, so the confirmation closes at once. */
  onConfirm: (target: OrganizationDocument) => void;
  retryStale: RetryStale;
};

/** Confirmation before a document leaves every linked record for the trash. */
export function ContextualDocumentsDeleteDialog({
  target,
  open,
  onOpenChange,
  onConfirm,
  retryStale,
}: ContextualDocumentsDeleteDialogProps): ReactElement {
  const guard = useStaleRecordGuard(retryStale, () => {
    if (target) onConfirm(target);
  });
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Datei in Papierkorb verschieben?"
      description={target ? getDeleteDescription(target) : ''}
      confirmLabel="In Papierkorb verschieben"
      variant="destructive"
      closesAtOnce
      confirmDisabled={Boolean(retryStale)}
      onConfirm={guard.onWrite}
    >
      {guard.feedback}
    </ConfirmActionDialog>
  );
}
