'use client';

import type { ReactElement } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ContextualDocumentsRenameForm } from './contextual-documents-rename-form';

type ContextualDocumentsRenameDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  error: string | null;
  isPending: boolean;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
};

/** Renames one file of a contextual document list. */
export function ContextualDocumentsRenameDialog({
  open,
  onOpenChange,
  isPending,
  ...form
}: ContextualDocumentsRenameDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Datei umbenennen</DialogTitle>
          <DialogDescription>
            Vergib einen klaren Namen, damit das Dokument später leicht gefunden wird.
          </DialogDescription>
        </DialogHeader>
        <ContextualDocumentsRenameForm {...form} isPending={isPending} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
