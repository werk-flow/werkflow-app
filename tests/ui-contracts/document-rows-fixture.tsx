import { useEffect, useState, type ReactElement } from 'react';
import { DocumentLibraryBody } from '@/components/dokumente/document-library-body';
import { DocumentLibraryBreadcrumbs } from '@/components/dokumente/document-library-breadcrumbs';
import {
  DocumentLibraryMobileList,
  type DocumentLibraryRowActions,
} from '@/components/dokumente/document-library-mobile-list';
import { DocumentLibraryPreview, useDocumentPreview } from '@/components/dokumente/document-library-preview';
import { DocumentLibraryTable } from '@/components/dokumente/document-library-table';
import { DocumentLibraryTrashButton } from '@/components/dokumente/document-library-view-switch';
import type { DocumentRowActions } from '@/components/dokumente/document-row-actions';
import { DocumentWorkContextView } from '@/components/dokumente/document-work-context-view';
import { useDocumentLibraryDropTargets } from '@/components/dokumente/use-document-library-drop-targets';
import { useDocumentLibraryMutations } from '@/components/dokumente/use-document-library-mutations';
import { useDocumentLibraryNavigation } from '@/components/dokumente/use-document-library-navigation';
import { useDocumentLibrarySelection } from '@/components/dokumente/use-document-library-selection';
import type { DocumentFolder, DocumentLink, OrganizationDocument } from '@/lib/documents/types';
import type { Job } from '@/lib/jobs/types';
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

const ignore = () => undefined;

function documentActions(onOpen: (name: string) => void): DocumentRowActions {
  return {
    onOpenDocument: (item) => onOpen(item.displayName),
    onDetailsDocument: (item) => onOpen(`Details: ${item.displayName}`),
    onRenameDocument: ignore,
    onLinkDocument: ignore,
    onMoveDocument: ignore,
    onCopyDocument: ignore,
    onDeleteDocument: ignore,
    onRestoreDocument: ignore,
    onPermanentDeleteDocument: ignore,
  };
}

function libraryRowActions(onOpen: (name: string) => void): DocumentLibraryRowActions {
  return {
    ...documentActions(onOpen),
    onOpenFolder: (item) => onOpen(item.name),
    onRenameFolder: ignore,
    onMoveFolder: ignore,
    onCopyFolder: ignore,
    onDeleteFolder: ignore,
  };
}

/** The library's table and phone rows on a real selection; the output names what a row opened. */
export function DocumentRowsFixture(): ReactElement {
  const [folderIds, setFolderIds] = useState(new Set<string>());
  const [documentIds, setDocumentIds] = useState(new Set<string>());
  const [opened, setOpened] = useState('nichts');
  const [scope, setScope] = useState('folders');
  const [offerLeft, setOfferLeft] = useState(false);
  const listed = offerLeft ? documents.filter(({ id }) => id !== 'offer') : documents;
  const preview = useDocumentPreview(listed, scope);
  const toggled = (ids: Set<string>, id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const rowActions = libraryRowActions(setOpened);
  const shared = {
    folders: [folder],
    documents: listed,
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
        paged={false}
        isItemPending={() => false}
        previewOf={preview.rowPreview}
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
      {preview.shown && (
        <aside aria-label="Vorschau">
          <DocumentLibraryPreview
            document={preview.shown}
            onClose={preview.close}
            onOpen={rowActions.onOpenDocument}
            onDetails={rowActions.onDetailsDocument}
          />
        </aside>
      )}
      <button type="button" onClick={() => setScope(scope === 'all' ? 'folders' : 'all')}>
        Ansicht wechseln
      </button>
      <button type="button" onClick={() => setOfferLeft(true)}>
        Angebot entfernen
      </button>
    </main>
  );
}

const openFolder: DocumentFolder = {
  ...folder,
  id: 'open-folder',
  parentFolderId: folder.id,
  name: 'Angebote',
};
const folderPath = [folder, openFolder];
const NO_ROWS = { folders: [], jobs: [], projects: [], clients: [], employees: [] };

/** An opened folder with its path, the bin and the library's own drop rules; the output names what a drop did. */
export function DocumentDropTargetsFixture(): ReactElement {
  const [files, setFiles] = useState(() => [contractDocument('offer', 'Angebot.pdf')]);
  const [dropped, setDropped] = useState('nichts');
  const mutations = useDocumentLibraryMutations(files);
  const location = { currentFolderId: openFolder.id, view: 'folders' } as const;
  const rows = { documents: mutations.documents, folders: [], allFolders: folderPath };
  const selection = useDocumentLibrarySelection({ ...rows, ...location });
  const navigation = useDocumentLibraryNavigation({
    ...location,
    initialSearchQuery: '',
    category: 'all',
    linkFilter: 'all',
    page: 1,
    folderPage: 1,
    isMutating: false,
    isNavigationPending: false,
    startNavigationTransition: (callback) => void callback(),
    clearSelection: selection.clearSelection,
  });
  const dropTargets = useDocumentLibraryDropTargets({
    ...rows,
    currentFolderId: openFolder.id,
    visibleView: navigation.visibleView,
    isTrashView: false,
    mutations,
    selection,
    onDeleteSelection: ({ documentsToDelete }) =>
      setDropped(`gelöscht: ${documentsToDelete.map(({ id }) => id).join()}`),
  });
  const preview = useDocumentPreview(mutations.documents, location.view);
  useEffect(() => {
    window.uiContractMoveFile = (documentId, folderId) => {
      setFiles((current) => current.filter(({ id }) => id !== documentId));
      setDropped(`verschoben: ${documentId} nach ${folderId ?? 'Dokumente'}`);
    };
  }, []);
  return (
    <main className="px-4 sm:px-6">
      <h1>Komponentenverträge</h1>
      <output aria-label="Abgelegt">{dropped}</output>
      <DocumentLibraryTrashButton library={{ navigation, dropTargets, isMutating: false }} />
      <DocumentLibraryBreadcrumbs
        currentFolderId={openFolder.id}
        breadcrumbs={folderPath}
        dropTargetId={dropTargets.breadcrumbDropTargetId}
        onNavigateToFolder={navigation.navigateToFolder}
        onDragOverFolder={dropTargets.handleBreadcrumbDragOver}
        onDragLeaveFolder={() => dropTargets.setBreadcrumbDropTargetId(null)}
        onDropOnFolder={dropTargets.handleBreadcrumbDrop}
      />
      <DocumentLibraryBody
        {...NO_ROWS}
        documents={mutations.documents}
        isWorkView={false}
        isTrashView={false}
        empty={EMPTY}
        paged={false}
        isItemBusy={() => false}
        rowActions={libraryRowActions(ignore)}
        selection={selection}
        dropTargets={dropTargets}
        previewOf={preview.rowPreview}
        onBatchMoveSelection={ignore}
        onBatchCopySelection={ignore}
        onBatchDeleteSelection={ignore}
      />
    </main>
  );
}

const CREATED = {
  organizationId: 'contract-organization',
  createdBy: 'contract-user',
  createdAt: '2026-11-02T08:00:00.000Z',
  updatedAt: '2026-11-02T08:00:00.000Z',
};
const UNPLANNED = { clientId: null, description: null, siteId: null, contactId: null, executionVersion: 1 };

function linkedJob(id: string, projectId: string | null): Job {
  return {
    ...CREATED,
    ...UNPLANNED,
    id,
    projectId,
    jobNumber: `A-${id}`,
    title: id,
    status: 'nicht_bearbeitet',
    executionState: null,
    priority: 'mittel',
    plannedDate: null,
    plannedTime: null,
    estimatedDurationMinutes: null,
    plannedWorkingMinutes: null,
    actualCompletionDate: null,
    location: null,
  };
}

function linkedDocument(
  name: string,
  ...targets: Partial<Pick<DocumentLink, 'jobId' | 'projectId' | 'clientId' | 'employeeId'>>[]
): OrganizationDocument {
  return {
    ...contractDocument(name, name),
    links: targets.map((target, index) => ({
      ...customerLink,
      id: `${name}-${index}`,
      documentId: name,
      clientId: null,
      ...target,
    })),
  };
}

const LINKED = {
  documents: [
    linkedDocument('Pass.pdf', { employeeId: 'employee' }),
    linkedDocument('Bericht.pdf', { jobId: 'Wartung' }, { clientId: 'client' }),
    linkedDocument(`Strangschema ${'Haus 3 bis 7 '.repeat(12)}.pdf`, { jobId: 'Rohbau' }),
    linkedDocument('Projektplan.pdf', { projectId: 'project' }),
  ],
  jobs: [linkedJob('Wartung', null), linkedJob('Rohbau', 'project')],
  projects: [
    {
      ...CREATED,
      ...UNPLANNED,
      id: 'project',
      name: `Neubau ${'Wohnanlage Sonnenhang '.repeat(6)}`,
      projectNumber: 'P-1',
      statusOverride: null,
      executionStateOverride: null,
      executionOverrideReason: null,
      plannedStartDate: null,
      plannedEndDate: null,
      client: null,
      jobCount: 1,
      completedJobCount: 0,
      inProgressJobCount: 0,
      parkedJobCount: 0,
    },
  ],
  clients: [
    {
      ...CREATED,
      id: 'client',
      name: 'Familie Sommer',
      clientType: 'privat' as const,
      customerNumber: null,
      invoiceEmail: null,
      invoiceDelivery: 'email' as const,
      email: null,
      phone: null,
      address: null,
      notes: null,
    },
  ],
  employees: [{ userId: 'employee', name: 'Lea Roth', email: null }],
};

/** The library's files under the records they are linked to; the output names what a row opened. */
export function DocumentWorkContextFixture(): ReactElement {
  const [opened, setOpened] = useState('nichts');
  return (
    <main className="px-4 sm:px-6">
      <h1>Komponentenverträge</h1>
      <output aria-label="Geöffnet">{opened}</output>
      <DocumentWorkContextView
        {...LINKED}
        onResetFilters={null}
        isItemPending={() => false}
        rowActions={documentActions(setOpened)}
      />
    </main>
  );
}
