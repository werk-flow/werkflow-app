'use client';

import { useTransition } from 'react';

import { DokumenteTabContentSkeleton } from '@/components/loading-states/dokumente-page-skeleton';
import { ListDropSurface } from '@/components/shared/list-drop-surface';
import { ListPage, ListPagePager } from '@/components/shared/list-page';
import type { RegionState } from '@/components/shared/section';
import { useListNavigation } from '@/hooks/use-list-navigation';
import type {
  DocumentEmployee,
  DocumentFolder,
  DocumentLibraryCategoryFilter,
  DocumentLibraryLinkFilter,
  DocumentLibraryView,
  OrganizationDocument,
} from '@/lib/documents/types';
import type { Client, Job, ProjectWithDetails } from '@/lib/jobs/types';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { DocumentLibrarySelectionActions } from './document-library-selection-actions';
import { DocumentLibraryBody } from './document-library-body';
import {
  DocumentLibraryBreadcrumbs,
  DocumentLibraryBreadcrumbsSkeleton,
} from './document-library-breadcrumbs';
import { DocumentLibraryDialogs } from './document-library-dialogs';
import { DOCUMENT_PRIMARY, DocumentLibraryFrame, DocumentUnavailableNotice } from './document-library-frame';
import { DocumentLibraryCreateMenu, DocumentLibraryPickers } from './document-library-header-actions';
import { DocumentLibraryPreview, useDocumentPreview, type DocumentPreview } from './document-library-preview';
import { documentLibraryTools } from './document-library-toolbar';
import { DocumentLibraryTrashButton } from './document-library-view-switch';
import { MoveDestinationDialog } from './document-move-destination-dialog';
import { type DocumentLibrary, useDocumentLibrary } from './use-document-library';
import type { DocumentMoveCopy } from './use-document-move-copy';

/** What the address asks the library for. */
type LibraryRequest = {
  page: number;
  folderPage: number;
  view: DocumentLibraryView;
  searchQuery: string;
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
  currentFolderId: string | null;
  initialDocumentId: string | null;
  initialDocument: OrganizationDocument | null;
};

type LibraryData = {
  total: number;
  folderTotal: number;
  breadcrumbs: DocumentFolder[];
  folders: DocumentFolder[];
  allFolders: DocumentFolder[];
  documents: OrganizationDocument[];
  jobs: Job[];
  projects: ProjectWithDetails[];
  clients: Client[];
  employees: DocumentEmployee[];
};

const UNREAD_LIBRARY: LibraryData = {
  total: 0,
  folderTotal: 0,
  breadcrumbs: [],
  folders: [],
  allFolders: [],
  documents: [],
  jobs: [],
  projects: [],
  clients: [],
  employees: [],
};

type LibraryContent = LibraryRequest & LibraryData & { readFailed: boolean };

type DocumentMoveCopyDialogProps = {
  moveCopy: DocumentMoveCopy;
  allFolders: DocumentFolder[];
  documents: OrganizationDocument[];
  onCreateFolder: (parentFolderId: string | null) => void;
  onOpenDocument: (document: OrganizationDocument) => void;
};

/**
 * The destination dialog for the items the move/copy state holds. Each opening
 * remounts it; a retry after a partial failure keeps the chosen destination.
 */
function DocumentMoveCopyDialog({
  moveCopy,
  allFolders,
  documents,
  onCreateFolder,
  onOpenDocument,
}: DocumentMoveCopyDialogProps) {
  const { moveCopyDialog } = moveCopy;

  return (
    <MoveDestinationDialog
      key={
        moveCopyDialog
          ? `${moveCopyDialog.mode}-${moveCopyDialog.sourceFolderId ?? 'root'}`
          : 'move-copy-closed'
      }
      open={!!moveCopyDialog}
      mode={moveCopyDialog?.mode ?? 'move'}
      title={moveCopyDialog?.mode === 'copy' ? 'Kopieren nach' : 'Verschieben nach'}
      description={
        moveCopyDialog && moveCopyDialog.documents.length + moveCopyDialog.folders.length > 1
          ? 'Wähle den Zielordner für die ausgewählten Einträge.'
          : moveCopyDialog?.documents[0] && moveCopyDialog.documents.length === 1
            ? `Wähle den Zielordner für „${moveCopyDialog.documents[0].displayName}“.`
            : moveCopyDialog?.folders[0] && moveCopyDialog.folders.length === 1
              ? `Wähle den Zielordner für „${moveCopyDialog.folders[0].name}“.`
              : 'Wähle den Zielordner.'
      }
      allFolders={allFolders}
      visibleDocuments={documents}
      selectedDocuments={moveCopyDialog?.documents ?? []}
      selectedFolders={moveCopyDialog?.folders ?? []}
      sourceFolderId={moveCopyDialog?.sourceFolderId ?? null}
      isPending={moveCopy.isRunning}
      progress={moveCopy.progress}
      error={moveCopy.moveCopyError}
      onOpenChange={moveCopy.handleMoveCopyOpenChange}
      onConfirm={moveCopy.handleMoveCopyConfirm}
      onCreateFolder={onCreateFolder}
      onOpenDocument={onOpenDocument}
    />
  );
}

type ListNavigation = ReturnType<typeof useListNavigation>;

/**
 * The library's state hooks in their call order. It holds the library's named
 * `useTransition` exception (folder navigation).
 */
function useDocumentLibraryContentState({
  view,
  searchQuery: initialSearchQuery,
  category,
  linkFilter,
  currentFolderId,
  page,
  folderPage,
  folders,
  allFolders,
  documents: serverDocuments,
  initialDocumentId,
  initialDocument,
  readFailed,
}: LibraryContent) {
  const paginationNavigation = useListNavigation();
  const [isNavigationPending, startNavigationTransition] = useTransition();
  const library = useDocumentLibrary({
    view,
    initialSearchQuery,
    category,
    linkFilter,
    currentFolderId,
    page,
    folderPage,
    folders,
    allFolders,
    serverDocuments,
    initialDocument,
    initialDocumentId,
    readFailed,
    isNavigationPending,
    startNavigationTransition,
  });
  return { paginationNavigation, isNavigationPending, library };
}

type LibraryListProps = {
  content: LibraryContent;
  library: DocumentLibrary;
  preview: DocumentPreview;
  paginationNavigation: ListNavigation;
};

function libraryResults({
  content,
  library,
  preview,
}: Pick<LibraryListProps, 'content' | 'library' | 'preview'>): RegionState {
  const { category, linkFilter } = content;
  const { navigation, selection, deleteActions } = library;
  const { pendingView, searchQuery } = navigation;
  if (pendingView !== null)
    return { kind: 'loading', skeleton: <DokumenteTabContentSkeleton view={pendingView} /> };
  if (content.readFailed)
    return {
      kind: 'failed',
      message: 'Dokumente konnten nicht geladen werden',
      detail:
        'Die Dokumentenbibliothek ist gerade nicht erreichbar. Deine Dateien sind davon nicht betroffen.',
    };
  const filtered = searchQuery.trim() !== '' || category !== 'all' || linkFilter !== 'all';
  return {
    kind: 'ready',
    content: (
      <DocumentLibraryBody
        isWorkView={navigation.visibleView === 'work'}
        isTrashView={library.isTrashView}
        empty={{
          trash: library.isTrashView,
          inFolder: content.currentFolderId !== null,
          onReset: filtered ? navigation.resetSearch : null,
          onUpload: () => library.upload.fileInputRef.current?.click(),
        }}
        folders={content.folders}
        documents={library.documents}
        jobs={content.jobs}
        projects={content.projects}
        clients={content.clients}
        employees={content.employees}
        paged={Math.max(content.total, content.folderTotal) > LIST_PAGE_SIZE}
        isItemBusy={library.mutations.busy.isBusy}
        rowActions={library.rowActions}
        selection={selection}
        dropTargets={library.dropTargets}
        previewOf={preview.rowPreview}
        onBatchMoveSelection={library.openBatchMoveSelectionDialog}
        onBatchCopySelection={library.openBatchCopySelectionDialog}
        onBatchDeleteSelection={deleteActions.handleBatchDelete}
      />
    ),
  };
}

/** The library's tools, folder path, results and pagers. */
function DocumentLibraryList({ content, library, preview, paginationNavigation }: LibraryListProps) {
  const { category, linkFilter } = content;
  const { navigation, dropTargets, selection, upload } = library;
  const paged = navigation.pendingView === null && !content.readFailed;
  const changePage = (key: 'page' | 'folderPage') => (nextPage: number) => {
    selection.clearSelection();
    paginationNavigation.navigate({ [key]: nextPage });
  };
  return (
    <DocumentLibraryFrame
      tools={documentLibraryTools({ navigation, category, linkFilter })}
      jump={<DocumentLibraryTrashButton library={library} />}
      notice={
        navigation.visibleView === 'folders' &&
        navigation.visibleFolderId !== null &&
        (content.currentFolderId === null ? (
          <DocumentLibraryBreadcrumbsSkeleton />
        ) : (
          <DocumentLibraryBreadcrumbs
            currentFolderId={content.currentFolderId}
            breadcrumbs={content.breadcrumbs}
            dropTargetId={dropTargets.breadcrumbDropTargetId}
            onNavigateToFolder={navigation.navigateToFolder}
            onDragOverFolder={dropTargets.handleBreadcrumbDragOver}
            onDragLeaveFolder={() => dropTargets.setBreadcrumbDropTargetId(null)}
            onDropOnFolder={dropTargets.handleBreadcrumbDrop}
          />
        ))
      }
      results={libraryResults({ content, library, preview })}
      preview={
        preview.shown && (
          <DocumentLibraryPreview
            document={preview.shown}
            onClose={preview.close}
            onOpen={library.rowActions.onOpenDocument}
            onDetails={library.rowActions.onDetailsDocument}
          />
        )
      }
      pagination={
        paged && (
          <ListPagePager
            label="Dokumente"
            page={content.page}
            total={content.total}
            busy={paginationNavigation.busy}
            onPageChange={changePage('page')}
          />
        )
      }
      sections={
        paged && (
          <ListPagePager
            label="Ordner"
            page={content.folderPage}
            total={content.folderTotal}
            busy={paginationNavigation.busy}
            onPageChange={changePage('folderPage')}
          />
        )
      }
      selection={
        <>
          {navigation.visibleView !== 'work' && <DocumentLibrarySelectionActions library={library} />}
          {/* Beside the list, the hidden inputs would give the loaded page one level more than its skeleton. */}
          <DocumentLibraryPickers
            fileInputRef={upload.fileInputRef}
            folderInputRef={upload.folderInputRef}
            handleUpload={upload.handleUpload}
            handleFolderInput={upload.handleFolderInput}
          />
        </>
      }
    />
  );
}

/**
 * The document library page. `useDocumentLibrary` owns the state; this
 * component lays out the list page, its create menu and the dialogs.
 */
export function DocumentLibraryContent({
  request,
  data,
}: {
  request: LibraryRequest;
  /** Null when the library could not be read: the page keeps its tools, and the results say so. */
  data: LibraryData | null;
}) {
  const content = { ...request, ...(data ?? UNREAD_LIBRARY), readFailed: data === null };
  const { currentFolderId, allFolders } = content;
  const { paginationNavigation, isNavigationPending, library } = useDocumentLibraryContentState(content);
  const { upload, navigation } = library;
  const preview = useDocumentPreview(
    library.documents,
    [
      navigation.visibleView,
      navigation.visibleFolderId,
      content.page,
      content.searchQuery,
      content.category,
      content.linkFilter,
    ].join('|'),
  );

  return (
    <ListPage
      title="Dokumente"
      primary={{
        ...DOCUMENT_PRIMARY,
        kind: 'menu',
        disabled: isNavigationPending,
        menu: (trigger) =>
          library.canUseUploadActions ? (
            <DocumentLibraryCreateMenu
              trigger={trigger}
              library={library}
              currentFolderId={currentFolderId}
            />
          ) : null,
      }}
    >
      <ListDropSurface
        over={upload.isDragActive}
        onDragOver={upload.handleDragOver}
        onDragLeave={upload.handleDragLeave}
        onDrop={upload.handleDrop}
      >
        {data && request.initialDocumentId && !request.initialDocument && <DocumentUnavailableNotice />}
        <DocumentLibraryList
          content={content}
          library={library}
          preview={preview}
          paginationNavigation={paginationNavigation}
        />
        <DocumentLibraryDialogs
          library={library}
          uploadTargetFolderId={library.navigation.visibleView === 'folders' ? currentFolderId : null}
          moveCopyDialog={
            // Without the folder list every folder would look empty.
            !content.readFailed && (
              <DocumentMoveCopyDialog
                moveCopy={library.moveCopy}
                allFolders={allFolders}
                documents={library.documents}
                onCreateFolder={library.folderCreation.openCreateFolderDialog}
                onOpenDocument={library.viewer.openDocumentViewer}
              />
            )
          }
        />
      </ListDropSurface>
    </ListPage>
  );
}
