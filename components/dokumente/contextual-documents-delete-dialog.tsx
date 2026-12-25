'use client';

import type { ReactElement } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import type { OrganizationDocument } from '@/lib/documents/types';
import { getDeleteDescription } from './contextual-documents-context';

type ContextualDocumentsDeleteDialogProps = {
  /** The document to move to the trash; null while the dialog is closed. */
  target: OrganizationDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Moves the document to the trash; its row shows the running step and a failure, so the confirmation closes at once. */
  onConfirm: (target: OrganizationDocument) => void;
};

/** Confirmation before a document leaves every linked record for the trash. */
export function ContextualDocumentsDeleteDialog({
  target,
  open,
  onOpenChange,
  onConfirm,
}: ContextualDocumentsDeleteDialogProps): ReactElement {
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Datei in Papierkorb verschieben?"
      description={target ? getDeleteDescription(target) : ''}
      confirmLabel="In Papierkorb verschieben"
      variant="destructive"
      closesAtOnce
      onConfirm={() => {
        if (target) onConfirm(target);
      }}
    />
  );
}
