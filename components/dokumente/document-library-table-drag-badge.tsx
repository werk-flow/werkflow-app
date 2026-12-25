'use client';

import { createElement, type ReactElement } from 'react';
import { File, Folder } from 'lucide-react';

import { getFileIcon } from './document-library-file-labels';
import {
  getDragSelectionLabel,
  type DocumentLibraryTableItem,
  type DocumentTableDragSelection,
} from './document-library-table-items';

type DocumentLibraryTableDragBadgeProps = {
  draggedItem: DocumentLibraryTableItem;
  draggedSelection: DocumentTableDragSelection;
  dragPosition: { x: number; y: number };
};

/** What the pointer carries while rows are dragged: the kinds and how many. */
export function DocumentLibraryTableDragBadge({
  draggedItem,
  draggedSelection,
  dragPosition,
}: DocumentLibraryTableDragBadgeProps): ReactElement {
  const hasFolders = draggedSelection.folderIds.length > 0;
  const hasDocuments = draggedSelection.documentIds.length > 0;
  // Only a drag of documents alone shows the grabbed file's own glyph.
  const documentIcon =
    draggedItem.kind === 'document' && !hasFolders ? getFileIcon(draggedItem.document) : File;
  return (
    <div
      className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-md bg-popover px-3 py-2 text-action font-semibold whitespace-nowrap text-popover-foreground shadow-float ring-1 ring-border"
      style={{
        left: dragPosition.x + 14,
        top: dragPosition.y + 14,
      }}
    >
      {hasFolders && <Folder className="size-4 shrink-0 text-muted-foreground" />}
      {hasDocuments && createElement(documentIcon, { className: 'size-4 shrink-0 text-muted-foreground' })}
      {getDragSelectionLabel(draggedSelection)}
    </div>
  );
}
