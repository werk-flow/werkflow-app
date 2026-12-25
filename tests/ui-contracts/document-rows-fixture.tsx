import { useState, type ReactElement } from 'react';
import {
  DocumentLibraryMobileList,
  type DocumentLibraryRowActions,
} from '@/components/dokumente/document-library-mobile-list';
import { DocumentLibraryTable } from '@/components/dokumente/document-library-table';
import type { DocumentRowActions } from '@/components/dokumente/document-row-actions';
import { DocumentWorkContextView } from '@/components/dokumente/document-work-context-view';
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
    onDetailsDocument: ignore,
    onRenameDocument: ignore,
    onLinkDocument: ignore,
    onMoveDocument: ignore,
    onCopyDocument: ignore,
    onDeleteDocument: ignore,
    onRestoreDocument: ignore,
    onPermanentDeleteDocument: ignore,
  };
}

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
  const rowActions: DocumentLibraryRowActions = {
    ...documentActions(setOpened),
    onOpenFolder: (item) => setOpened(item.name),
    onRenameFolder: ignore,
    onMoveFolder: ignore,
    onCopyFolder: ignore,
    onDeleteFolder: ignore,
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
        paged={false}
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
