'use client';

import type { DocumentEmployee, DocumentFolder, OrganizationDocument } from '@/lib/documents/types';
import type { Client, Job, ProjectWithDetails } from '@/lib/jobs/types';
import {
  DocumentLibraryMobileList,
  type DocumentLibraryEmpty,
  type DocumentLibraryRowActions,
} from './document-library-mobile-list';
import type { DocumentRowPreview } from './document-library-preview';
import { DocumentLibraryTable } from './document-library-table';
import { DocumentWorkContextView } from './document-work-context-view';
import type { DocumentLibraryDropTargets } from './use-document-library-drop-targets';
import type { DocumentLibrarySelection } from './use-document-library-selection';

type DocumentLibraryBodyProps = {
  isWorkView: boolean;
  isTrashView: boolean;
  empty: DocumentLibraryEmpty;
  folders: DocumentFolder[];
  documents: OrganizationDocument[];
  jobs: Job[];
  projects: ProjectWithDetails[];
  clients: Client[];
  employees: DocumentEmployee[];
  /** A pager follows the list. */
  paged: boolean;
  isItemBusy: (itemId: string) => boolean;
  rowActions: DocumentLibraryRowActions;
  selection: DocumentLibrarySelection;
  dropTargets: DocumentLibraryDropTargets;
  previewOf: (document: OrganizationDocument) => DocumentRowPreview;
  onBatchMoveSelection: () => void;
  onBatchCopySelection: () => void;
  onBatchDeleteSelection: () => void;
};

/** The library's results: the link view, or the phone rows and the table. */
export function DocumentLibraryBody(props: DocumentLibraryBodyProps) {
  const { isWorkView, documents, jobs, projects, clients, employees, isItemBusy, rowActions, empty } = props;
  if (isWorkView) {
    return (
      <DocumentWorkContextView
        documents={documents}
        onResetFilters={empty.onReset}
        jobs={jobs}
        projects={projects}
        clients={clients}
        employees={employees}
        isItemPending={isItemBusy}
        rowActions={rowActions}
      />
    );
  }

  return <DocumentLibraryBrowseContent {...props} />;
}

type DocumentLibraryBrowseContentProps = Omit<
  DocumentLibraryBodyProps,
  'isWorkView' | 'jobs' | 'projects' | 'clients' | 'employees'
>;

/** Folder and file browsing: the phone rows and the desktop table. */
function DocumentLibraryBrowseContent({
  isTrashView,
  empty,
  folders,
  documents,
  paged,
  isItemBusy,
  rowActions,
  selection,
  dropTargets,
  previewOf,
  onBatchMoveSelection,
  onBatchCopySelection,
  onBatchDeleteSelection,
}: DocumentLibraryBrowseContentProps) {
  return (
    <>
      <DocumentLibraryMobileList
        folders={folders}
        documents={documents}
        selectedFolderIds={selection.selectedFolderIds}
        selectedDocumentIds={selection.selectedDocumentIds}
        isTrashView={isTrashView}
        empty={empty}
        isItemBusy={isItemBusy}
        rowActions={rowActions}
        onToggleFolderSelection={selection.toggleFolderSelection}
        onToggleDocumentSelection={selection.toggleDocumentSelection}
      />
      <DocumentLibraryTable
        folders={folders}
        documents={documents}
        selectedFolderIds={selection.selectedFolderIds}
        selectedDocumentIds={selection.selectedDocumentIds}
        isTrashView={isTrashView}
        empty={empty}
        isPending={false}
        paged={paged}
        isItemPending={isItemBusy}
        previewOf={previewOf}
        {...rowActions}
        onToggleFolderSelection={selection.toggleFolderSelection}
        onToggleDocumentSelection={selection.toggleDocumentSelection}
        onSelectAllVisible={selection.selectAllVisible}
        onClearSelection={selection.clearSelection}
        onBatchMoveSelection={onBatchMoveSelection}
        onBatchCopySelection={onBatchCopySelection}
        onBatchDeleteSelection={onBatchDeleteSelection}
        onRectangleSelectionChange={selection.replaceSelection}
        onRectangleSelectionComplete={selection.suppressNextSelectionClear}
        onDragSelectionStart={dropTargets.setDraggedTableSelection}
        onDragSelectionEnd={dropTargets.handleDragSelectionEnd}
        onMoveItemsToFolder={dropTargets.handleMoveItemsToFolder}
        onMoveItemsToTrash={dropTargets.handleMoveItemsToTrash}
        onPointerDropTargetChange={dropTargets.handlePointerDropTargetChange}
        canDropSelectionIntoFolder={dropTargets.canDropSelectionIntoFolder}
      />
    </>
  );
}
