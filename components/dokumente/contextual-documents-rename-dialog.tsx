'use client';

import type { ReactElement } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ContextualDocumentsRenameForm } from './contextual-documents-rename-form';
import { useStaleRecordGuard, type RetryStale } from './stale-record-guard';

type ContextualDocumentsRenameDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  error: string | null;
  isPending: boolean;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  retryStale: RetryStale;
};

/** Renames one file of a contextual document list. */
export function ContextualDocumentsRenameDialog({
  open,
  onOpenChange,
  isPending,
  retryStale,
  onSubmit,
  ...form
}: ContextualDocumentsRenameDialogProps): ReactElement {
  const guard = useStaleRecordGuard(retryStale, onSubmit, 'Dein neuer Name bleibt erhalten.');
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Datei umbenennen</DialogTitle>
          <DialogDescription>
            Vergib einen klaren Namen, damit das Dokument später leicht gefunden wird.
          </DialogDescription>
        </DialogHeader>
        <ContextualDocumentsRenameForm
          {...form}
          isPending={isPending}
          feedback={guard.feedback}
          onSubmit={guard.onWrite}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
