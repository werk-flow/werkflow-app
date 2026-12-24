import { useState, type ReactElement } from 'react';
import {
  DocumentLibraryMobileList,
  type DocumentLibraryRowActions,
} from '@/components/dokumente/document-library-mobile-list';
import { DocumentLibraryTable } from '@/components/dokumente/document-library-table';
import type { DocumentFolder, DocumentLink, OrganizationDocument } from '@/lib/documents/types';
import { contractDocument } from './document-upload-boundaries';

const folder: DocumentFolder = {
  id: 'folder',
  organizationId: 'contract-organization',
  parentFolderId: null,
  name: 'Vorlagen',
  createdBy: 'contract-user',
  createdAt: '2026-11-02T08:00:00.000Z',
  updatedAt: '2026-11-02T08:00:00.000Z',
  creator: null,
};

const customerLink: DocumentLink = {
  id: 'customer-link',
  organizationId: 'contract-organization',
  documentId: 'offer',
  jobId: null,
  projectId: null,
  clientId: 'client',
  employeeId: null,
  requestId: null,
  equipmentId: null,
  serviceCaseId: null,
  maintenanceCoverageId: null,
  offerId: null,
  jobTitle: null,
  jobNumber: null,
  projectName: null,
  projectNumber: null,
  clientName: 'Familie Sommer',
  employeeName: null,
  employeeEmail: null,
  requestNumber: null,
  requestSummary: null,
  equipmentNumber: null,
  equipmentName: null,
  serviceCaseNumber: null,
  serviceCaseSummary: null,
  maintenanceCoverageNumber: null,
  offerNumber: null,
  createdBy: 'contract-user',
  createdAt: '2026-11-02T08:00:00.000Z',
};

const documents: OrganizationDocument[] = [
  {
    ...contractDocument('offer', 'Angebot.pdf'),
    uploader: {
      userId: 'contract-user',
      firstName: 'Lea',
      lastName: 'Roth',
      email: 'lea@example.test',
      avatarPath: null,
    },
    links: [customerLink],
    archive: {
      documentDate: '2026-11-02',
      retentionClass: 'ten_years',
      retentionEndsOn: '2036-12-31',
      filedAt: '2026-11-02T08:00:00.000Z',
      filer: null,
    },
  },
  // Deleted, as in the Papierkorb.
  {
    ...contractDocument('plan', `Strangschema ${'Haus 3 bis 7 '.repeat(12)}.pdf`),
    deletedAt: '2026-11-03T08:00:00.000Z',
  },
];

const EMPTY = { trash: false, inFolder: false, onReset: null, onUpload: () => undefined };

/** The library's table and phone rows on a real selection; the output names what a row opened. */
export function DocumentRowsFixture(): ReactElement {
  const [folderIds, setFolderIds] = useState(new Set<string>());
  const [documentIds, setDocumentIds] = useState(new Set<string>());
  const [opened, setOpened] = useState('nichts');
  const toggled = (ids: Set<string>, id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const ignore = () => undefined;
  const rowActions: DocumentLibraryRowActions = {
    onOpenFolder: (item) => setOpened(item.name),
    onRenameFolder: ignore,
    onMoveFolder: ignore,
    onCopyFolder: ignore,
    onDeleteFolder: ignore,
    onOpenDocument: (item) => setOpened(item.displayName),
    onDetailsDocument: ignore,
    onRenameDocument: ignore,
    onLinkDocument: ignore,
    onMoveDocument: ignore,
    onCopyDocument: ignore,
    onDeleteDocument: ignore,
    onRestoreDocument: ignore,
    onPermanentDeleteDocument: ignore,
  };
  const shared = {
    folders: [folder],
    documents,
    selectedFolderIds: folderIds,
    selectedDocumentIds: documentIds,
    isTrashView: false,
    empty: EMPTY,
    onToggleFolderSelection: (id: string) => setFolderIds((ids) => toggled(ids, id)),
    onToggleDocumentSelection: (id: string) => setDocumentIds((ids) => toggled(ids, id)),
  };
  return (
    <main className="px-4 sm:px-6">
      <h1>Komponentenverträge</h1>
      <output aria-label="Geöffnet">{opened}</output>
      <DocumentLibraryTable
        {...shared}
        {...rowActions}
        isPending={false}
        isItemPending={() => false}
        onSelectAllVisible={() => {
          setFolderIds(new Set([folder.id]));
          setDocumentIds(new Set(documents.map(({ id }) => id)));
        }}
        onClearSelection={() => {
          setFolderIds(new Set());
          setDocumentIds(new Set());
        }}
        onRectangleSelectionChange={(selection) => {
          setFolderIds(selection.folderIds);
          setDocumentIds(selection.documentIds);
        }}
        onRectangleSelectionComplete={ignore}
        onBatchMoveSelection={ignore}
        onBatchCopySelection={ignore}
        onBatchDeleteSelection={ignore}
        onDragSelectionStart={ignore}
        onDragSelectionEnd={ignore}
        onMoveItemsToFolder={({ selection }) => setOpened(`verschoben: ${selection.documentIds.join()}`)}
        onMoveItemsToTrash={ignore}
        onPointerDropTargetChange={ignore}
        canDropSelectionIntoFolder={() => true}
      />
      <DocumentLibraryMobileList {...shared} rowActions={rowActions} isItemBusy={() => false} />
    </main>
  );
}
