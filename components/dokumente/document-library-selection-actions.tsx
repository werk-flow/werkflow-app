'use client';

import { Copy, MoveRight, Trash2, Undo2 } from 'lucide-react';
import { BulkBar } from '@/components/shared/bulk-bar';
import type { DocumentLibrary } from './use-document-library';

export function DocumentLibrarySelectionActions({ library }: { library: DocumentLibrary }) {
  const { selection, deleteActions, isTrashView, mutations } = library;
  const disabled = mutations.busy.anyBusy;
  if (selection.selectedItemCount === 0) return null;
  return (
    <div data-document-selection-preserve="true">
      <BulkBar
        label="Ausgewählte Dokumente"
        onClear={selection.clearSelection}
        state={{
          kind: 'ready',
          count: selection.selectedItemCount,
          actions: isTrashView
            ? [
                {
                  label: 'Wiederherstellen',
                  icon: Undo2,
                  onClick: deleteActions.handleBatchRestore,
                  disabled: disabled || selection.selectedDocuments.length === 0,
                },
              ]
            : [
                {
                  label: 'Verschieben',
                  icon: MoveRight,
                  onClick: library.openBatchMoveSelectionDialog,
                  disabled,
                },
                { label: 'Kopieren', icon: Copy, onClick: library.openBatchCopySelectionDialog, disabled },
                {
                  label: 'Löschen',
                  icon: Trash2,
                  onClick: deleteActions.handleBatchDelete,
                  disabled,
                  variant: 'destructive',
                },
              ],
        }}
      />
    </div>
  );
}
