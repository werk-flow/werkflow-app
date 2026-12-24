'use client';

import { useRef, type ReactElement, type RefObject } from 'react';

import { ListSelectionSurface } from '@/components/shared/list-drop-surface';
import { ColumnsTableHeader, SkeletonRows } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import type { DocumentFolder, OrganizationDocument } from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import {
  DocumentLibraryEmptyState,
  DocumentLibraryMobileListSkeleton,
  type DocumentLibraryEmpty,
} from './document-library-mobile-list';
import { DocumentLibraryTableDragBadge } from './document-library-table-drag-badge';
import {
  DOCUMENT_COLUMNS,
  DOCUMENT_TABLE_CLASS,
  DocumentLibraryTableHeader,
} from './document-library-table-header';
import type { DocumentRowPreview } from './document-library-preview';
import {
  getSingleItemSelection,
  isTableItemSelected,
  type DocumentLibraryTableItem,
  type DocumentTableDragSelection,
  type DocumentTableItemSelection,
} from './document-library-table-items';
import {
  DocumentLibraryTableDocumentRow,
  DocumentLibraryTableFolderRow,
  type DocumentLibraryTableRowProps,
} from './document-library-table-rows';
import {
  getDocumentActionHandlers,
  type DocumentRowActions,
  type FolderActionHandlers,
} from './document-row-actions';
import { useDocumentLibraryTableClickSelection } from './use-document-library-table-click-selection';
import { useDocumentLibraryTableRectangleSelection } from './use-document-library-table-rectangle-selection';
import { useDocumentLibraryTableRowDrag } from './use-document-library-table-row-drag';
import { useDocumentLibraryTableSort } from './use-document-library-table-sort';

export type { DocumentTableDragSelection } from './document-library-table-items';

type DocumentLibraryTableProps = DocumentRowActions & {
  folders: DocumentFolder[];
  documents: OrganizationDocument[];
  selectedFolderIds: Set<string>;
  selectedDocumentIds: Set<string>;
  isTrashView: boolean;
  empty: DocumentLibraryEmpty;
  isPending: boolean;
  /** A pager follows the rows, so the area ends with them. */
  paged: boolean;
  isItemPending: (itemId: string) => boolean;
  previewOf: (document: OrganizationDocument) => DocumentRowPreview;
  onOpenFolder: (folder: DocumentFolder) => void;
  onRenameFolder: (folder: DocumentFolder) => void;
  onMoveFolder: (folder: DocumentFolder) => void;
  onCopyFolder: (folder: DocumentFolder) => void;
  onDeleteFolder: (folder: DocumentFolder) => void;
  onToggleFolderSelection: (folderId: string) => void;
  onToggleDocumentSelection: (documentId: string) => void;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onBatchMoveSelection: () => void;
  onBatchCopySelection: () => void;
  onBatchDeleteSelection: () => void;
  onRectangleSelectionChange: (selection: DocumentTableItemSelection) => void;
  onRectangleSelectionComplete: () => void;
  onDragSelectionStart: (selection: DocumentTableDragSelection) => void;
  onDragSelectionEnd: () => void;
  onMoveItemsToFolder: (input: {
    selection: DocumentTableDragSelection;
    targetFolderId: string | null;
  }) => void;
  onMoveItemsToTrash: (selection: DocumentTableDragSelection) => void;
  onPointerDropTargetChange: (
    target: { kind: 'folder'; folderId: string | null } | { kind: 'trash' } | null,
  ) => void;
  canDropSelectionIntoFolder: (
    selection: DocumentTableDragSelection,
    targetFolderId: string | null,
  ) => boolean;
};

export const DOCUMENT_ROW_DRAG_MIME = 'application/x-werkflow-document-row';

function getFolderActionHandlers(
  folder: DocumentFolder,
  props: DocumentLibraryTableProps,
): FolderActionHandlers {
  return {
    onOpen: () => props.onOpenFolder(folder),
    onMove: () => props.onMoveFolder(folder),
    onCopy: () => props.onCopyFolder(folder),
    onRename: () => props.onRenameFolder(folder),
    onDelete: () => props.onDeleteFolder(folder),
  };
}

type TableRowContext = {
  selection: DocumentTableItemSelection;
  selectedItemCount: number;
  rowRefs: RefObject<Map<string, HTMLTableRowElement>>;
  props: DocumentLibraryTableProps;
  handleRowPointerDown: ReturnType<typeof useDocumentLibraryTableRowDrag>['handleRowPointerDown'];
  clickSelection: ReturnType<typeof useDocumentLibraryTableClickSelection>;
};

function setRowRef(
  rowRefs: RefObject<Map<string, HTMLTableRowElement>>,
  key: string,
  node: HTMLTableRowElement | null,
): void {
  if (node) {
    rowRefs.current.set(key, node);
    return;
  }

  rowRefs.current.delete(key);
}

function getRowProps(item: DocumentLibraryTableItem, context: TableRowContext): DocumentLibraryTableRowProps {
  const { selection, selectedItemCount, rowRefs, props, handleRowPointerDown, clickSelection } = context;
  const { isItemPending, onRectangleSelectionChange } = props;
  const isSelected = isTableItemSelected(item, selection);
  return {
    isSelected,
    hasMultiSelection: selectedItemCount > 1,
    isPending: props.isPending,
    isItemPending: isItemPending(item.kind === 'folder' ? item.folder.id : item.document.id),
    rowRef: (node) => setRowRef(rowRefs, item.key, node),
    onPointerDown: (event) => handleRowPointerDown(event, item),
    onSelectionClick: (event) => clickSelection.handleRowSelectionClick(event, item),
    onToggleSelection: () => clickSelection.toggleItemSelection(item),
    onClearSelection: props.onClearSelection,
    onActionsMenuOpenChange: () => {
      if (!(isSelected && selectedItemCount > 1)) {
        onRectangleSelectionChange(getSingleItemSelection(item));
      }
    },
    onBatchMoveSelection: props.onBatchMoveSelection,
    onBatchCopySelection: props.onBatchCopySelection,
    onBatchDeleteSelection: props.onBatchDeleteSelection,
  };
}

/** The table's refs and interaction hooks, in their call order. */
function useDocumentLibraryTableState(props: DocumentLibraryTableProps) {
  const { selectedFolderIds, selectedDocumentIds, onRectangleSelectionChange } = props;
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const suppressClickRef = useRef(false);
  const selection: DocumentTableItemSelection = {
    folderIds: selectedFolderIds,
    documentIds: selectedDocumentIds,
  };
  const sort = useDocumentLibraryTableSort(props.folders, props.documents);
  const { sortedItems } = sort;
  const rectangleSelection = useDocumentLibraryTableRectangleSelection({
    tableContainerRef,
    rowRefs,
    suppressClickRef,
    sortedItems,
    onRectangleSelectionChange,
    onRectangleSelectionComplete: props.onRectangleSelectionComplete,
  });
  const rowDrag = useDocumentLibraryTableRowDrag({
    suppressClickRef,
    selection,
    onDragSelectionStart: props.onDragSelectionStart,
    onDragSelectionEnd: props.onDragSelectionEnd,
    onMoveItemsToFolder: props.onMoveItemsToFolder,
    onMoveItemsToTrash: props.onMoveItemsToTrash,
    onPointerDropTargetChange: props.onPointerDropTargetChange,
    canDropSelectionIntoFolder: props.canDropSelectionIntoFolder,
  });

  const clickSelection = useDocumentLibraryTableClickSelection({
    suppressClickRef,
    sortedItems,
    selection,
    onToggleFolderSelection: props.onToggleFolderSelection,
    onToggleDocumentSelection: props.onToggleDocumentSelection,
    onRectangleSelectionChange,
  });

  const selectedItemCount = sortedItems.filter((item) => isTableItemSelected(item, selection)).length;
  const allVisibleSelected = sortedItems.length > 0 && selectedItemCount === sortedItems.length;
  const rowContext: TableRowContext = {
    selection,
    selectedItemCount,
    rowRefs,
    props,
    handleRowPointerDown: rowDrag.handleRowPointerDown,
    clickSelection,
  };

  return {
    tableContainerRef,
    sort,
    rectangleSelection,
    rowDrag,
    allVisibleSelected,
    someVisibleSelected: selectedItemCount > 0,
    getRowProps: (item: DocumentLibraryTableItem) => getRowProps(item, rowContext),
  };
}

export function DocumentLibraryTable(props: DocumentLibraryTableProps): ReactElement {
  const {
    tableContainerRef,
    sort,
    rectangleSelection,
    rowDrag,
    allVisibleSelected,
    someVisibleSelected,
    getRowProps,
  } = useDocumentLibraryTableState(props);
  const { sortedItems } = sort;
  const { draggedItem, draggedSelection, dragTargetFolderId, dragPosition } = rowDrag;

  return (
    <ListSelectionSurface
      className={cn('hidden md:block', props.paged && 'min-h-0')}
      ref={tableContainerRef}
      rectangle={rectangleSelection.selectionBoxStyle}
      onPointerDown={rectangleSelection.handlePointerDown}
      onPointerMove={rectangleSelection.handlePointerMove}
      onPointerUp={rectangleSelection.handlePointerUp}
      onPointerCancel={rectangleSelection.handlePointerUp}
    >
      {sortedItems.length === 0 ? (
        <DocumentLibraryEmptyState {...props.empty} />
      ) : (
        <div className="@container">
          <Table list className={DOCUMENT_TABLE_CLASS} scrollLabel="Dokumente">
            <DocumentLibraryTableHeader
              selected={allVisibleSelected || (someVisibleSelected && 'indeterminate')}
              sortColumn={sort.sortColumn}
              sortDirection={sort.sortDirection}
              onSort={sort.handleSort}
              onToggleAllVisible={allVisibleSelected ? props.onClearSelection : props.onSelectAllVisible}
            />
            <TableBody>
              {sortedItems.map((item) =>
                item.kind === 'folder' ? (
                  <DocumentLibraryTableFolderRow
                    key={item.key}
                    folder={item.folder}
                    isDropTarget={dragTargetFolderId === item.folder.id}
                    handlers={getFolderActionHandlers(item.folder, props)}
                    {...getRowProps(item)}
                  />
                ) : (
                  <DocumentLibraryTableDocumentRow
                    key={item.key}
                    document={item.document}
                    isTrashView={props.isTrashView}
                    isDragActive={draggedItem !== null}
                    preview={props.previewOf(item.document)}
                    handlers={getDocumentActionHandlers(item.document, props)}
                    {...getRowProps(item)}
                  />
                ),
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {draggedItem && draggedSelection && dragPosition && (
        <DocumentLibraryTableDragBadge
          draggedItem={draggedItem}
          draggedSelection={draggedSelection}
          dragPosition={dragPosition}
        />
      )}
    </ListSelectionSurface>
  );
}

/** The library's loading frame: the desktop table and the phone rows from the same parts as the loaded ones. */
export function DocumentTableSkeleton() {
  return (
    <>
      <ListSelectionSurface className="hidden md:block">
        <div className="@container">
          <Table list className={DOCUMENT_TABLE_CLASS} scrollLabel="Dokumente">
            <ColumnsTableHeader columns={DOCUMENT_COLUMNS} />
            <TableBody>
              <SkeletonRows columns={DOCUMENT_COLUMNS} rows={10} interactive="select" />
            </TableBody>
          </Table>
        </div>
      </ListSelectionSurface>
      <DocumentLibraryMobileListSkeleton />
    </>
  );
}
