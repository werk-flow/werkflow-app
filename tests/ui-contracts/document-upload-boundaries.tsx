import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import {
  DocumentBatchUploadDialog,
  DocumentUploadDialog,
} from '@/components/dokumente/document-upload-dialog';
import { JobFilesSection } from '@/components/auftraege/work-pack/job-files-section';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { BannerProvider } from '@/components/ui/banner';
import { uploadDocumentVersionDirect } from '@/lib/documents/upload-client';
import {
  failedUploadRow,
  type DocumentUploadItem,
  type DocumentUploadRow,
} from '@/components/dokumente/document-upload-rows';
import type { OrganizationDocument } from '@/lib/documents/types';
import { answerReads, unexpectedRead } from './background-read-boundaries';

// The document upload's Server Actions for the upload dialog contract. The
// real upload client runs; the spec answers the storage PUTs. A finalize
// registers each document id once, like `finalize_document_upload`.

type UploadActions = typeof import('@/lib/documents/upload-actions');
type FolderActions = typeof import('@/lib/documents/folder-actions');
type DocumentActions = typeof import('@/lib/documents/actions');
type LibraryActions = typeof import('@/lib/documents/library-actions');
type SignatureActions = typeof import('@/lib/work-artifacts/signature-upload-actions');
type PersonnelActions = typeof import('@/lib/personnel/lifecycle-actions');

type ContractVersion = { versionNumber: number; uploadId: string; storagePath: string };

type DocumentUploadBoundaryState = {
  activeOrganizationId?: string;
  switchAfterRegistration?: string;
  droppedFolder?: boolean;
  ticketRequests?: string[];
  /** File names whose finalize registers the document, but whose answer never reaches the browser, once each. */
  loseFinalizeAnswer: string[];
  /** The file name of each issued upload ticket. */
  tickets: string[];
  /** The file name of each registered document. */
  registered: string[];
  /** What the dialog reported after each run. */
  completions: { failedCount: number; uploaded: string[] }[];
  /** File names whose next finalize fails before it registers anything, once each. */
  failFinalize: string[];
  /** The versions saved on the versioned document, the first one included, with the upload that saved each. */
  versions: ContractVersion[];
  /** Whether a manager filed the versioned document, so it takes no new version. */
  filed: boolean;
};

declare global {
  interface Window {
    uiContractDocumentUpload: DocumentUploadBoundaryState;
    uiContractRenderUploadOrganization: (id: string) => void;
    /** The names of the files a record holds when its section opens. */
    uiContractFiles?: string[];
    uiContractFailFileContext: () => void;
    uiContractAttached: string[];
    uiContractRenamed: string[];
    uiContractDeleted: string[];
    /** Another person deletes a file, and the page's next read arrives without it. */
    uiContractLoseFile: (name: string) => void;
    /** The page's next read lists the file with this name and id. */
    uiContractDeliverFile: (name: string, documentId: string) => void;
    /** The library saves a file in another folder, and the page's next read arrives without it. */
    uiContractMoveFile: (documentId: string, folderId: string | null) => void;
    /** The real version upload of the upload client, for the version retry contracts. */
    uiContractUploadVersion: typeof uploadDocumentVersionDirect;
  }
}

/** Takes the file name out of a once-only list; true when it was there. */
function takeOnce(list: string[], fileName: string): boolean {
  const index = list.indexOf(fileName);
  if (index < 0) return false;
  list.splice(index, 1);
  return true;
}

const registeredDocumentIds = new Set<string>();
let ticketCount = 0;
let versionTicketCount = 0;

function unexpectedDocumentAction(): never {
  throw new Error('This document action is outside the upload dialog contract.');
}

export function contractDocument(documentId: string, fileName: string): OrganizationDocument {
  return {
    canAddLinks: true,
    id: documentId,
    organizationId: 'contract-organization',
    folderId: null,
    category: 'other',
    storageBucket: 'contract-bucket',
    storagePath: `contract-organization/${documentId}/${fileName}`,
    originalFileName: fileName,
    displayName: fileName,
    mimeType: fileName.endsWith('.png') ? 'image/png' : 'application/pdf',
    sizeBytes: 64,
    uploadedBy: 'contract-user',
    copiedFromDocumentId: null,
    currentVersionNumber: 1,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    metadata: {},
    createdAt: '2026-11-02T08:00:00.000Z',
    updatedAt: '2026-11-02T08:00:00.000Z',
    uploader: null,
    links: [],
    origin: { sourceSystem: null, sourceReference: null },
    archive: null,
  };
}

export async function createDocumentUploadTicket(
  input: Parameters<UploadActions['createDocumentUploadTicket']>[0],
): ReturnType<UploadActions['createDocumentUploadTicket']> {
  window.uiContractDocumentUpload.ticketRequests?.push(input.fileName);
  const active = window.uiContractDocumentUpload.activeOrganizationId ?? 'contract-organization';
  if (input.expectedOrganizationId && input.expectedOrganizationId !== active)
    return { success: false, error: 'organization_changed' };
  ticketCount += 1;
  const documentId = `contract-document-${ticketCount}`;
  window.uiContractDocumentUpload.tickets.push(input.fileName);
  return {
    success: true,
    ticket: {
      documentId,
      storagePath: `contract-organization/staging/${documentId}`,
      uploadUrl: `http://localhost/storage/${documentId}/${encodeURIComponent(input.fileName)}`,
    },
  };
}

export async function finalizeDocumentUpload(
  input: Parameters<UploadActions['finalizeDocumentUpload']>[0],
): ReturnType<UploadActions['finalizeDocumentUpload']> {
  const state = window.uiContractDocumentUpload;
  if (
    input.expectedOrganizationId &&
    input.expectedOrganizationId !== (state.activeOrganizationId ?? 'contract-organization')
  )
    return { success: false, error: 'organization_changed' };
  if (registeredDocumentIds.has(input.documentId)) return { success: false, error: 'already_finalized' };
  registeredDocumentIds.add(input.documentId);
  state.registered.push(input.fileName);
  if (state.switchAfterRegistration === input.fileName) state.activeOrganizationId = 'other-organization';
  if (takeOnce(state.loseFinalizeAnswer, input.fileName)) throw new TypeError('Failed to fetch');
  return { success: true, document: contractDocument(input.documentId, input.fileName) };
}

function versionPath(documentId: string, versionNumber: number, fileName: string): string {
  return `contract-organization/${documentId}/v${versionNumber}/${fileName}`;
}

function currentVersion(): ContractVersion {
  const current = window.uiContractDocumentUpload.versions.at(-1);
  if (!current) throw new Error('The versioned contract document needs its first version.');
  return current;
}

export async function createDocumentVersionUploadTicket(
  input: Parameters<UploadActions['createDocumentVersionUploadTicket']>[0],
): ReturnType<UploadActions['createDocumentVersionUploadTicket']> {
  const versionNumber = currentVersion().versionNumber + 1;
  versionTicketCount += 1;
  const storagePath = versionPath(input.documentId, versionNumber, input.fileName);
  return {
    success: true,
    ticket: {
      documentId: input.documentId,
      versionNumber,
      uploadId: `contract-version-upload-${versionTicketCount}`,
      storagePath,
      uploadUrl: `http://localhost/storage/${input.documentId}/${encodeURIComponent(input.fileName)}`,
    },
  };
}

/**
 * Saves a version when the document is not filed and its number is the next
 * one, like `finalize_document_version_upload`. A version of another number
 * is `already_finalized` when this upload saved it, like the Server Action.
 */
export async function finalizeDocumentVersionUpload(
  input: Parameters<UploadActions['finalizeDocumentVersionUpload']>[0],
): ReturnType<UploadActions['finalizeDocumentVersionUpload']> {
  const state = window.uiContractDocumentUpload;
  if (takeOnce(state.failFinalize, input.fileName)) return { success: false, error: 'load_failed' };
  if (state.filed) return { success: false, error: 'document_filed' };
  if (input.versionNumber !== currentVersion().versionNumber + 1) {
    const ownVersion = state.versions.some(
      (version) => version.versionNumber === input.versionNumber && version.uploadId === input.uploadId,
    );
    return { success: false, error: ownVersion ? 'already_finalized' : 'version_conflict' };
  }
  const storagePath = versionPath(input.documentId, input.versionNumber, input.fileName);
  state.versions.push({ versionNumber: input.versionNumber, uploadId: input.uploadId, storagePath });
  if (takeOnce(state.loseFinalizeAnswer, input.fileName)) throw new TypeError('Failed to fetch');
  const { originalFileName, ...document } = contractDocument(input.documentId, input.fileName);
  return {
    success: true,
    version: {
      ...document,
      documentId: input.documentId,
      versionNumber: input.versionNumber,
      storagePath,
      originalFileName,
    },
  };
}

export const unlinkDocument: DocumentActions['unlinkDocument'] = unexpectedDocumentAction;
export const linkDocumentsToTarget: DocumentActions['linkDocumentsToTarget'] = async ({ documentIds }) => {
  window.uiContractAttached.push(...documentIds);
  return { success: true, linkedCount: documentIds.length };
};
export const deleteDocument: LibraryActions['deleteDocument'] = async (documentId) => {
  window.uiContractDeleted.push(documentId);
  window.uiContractLoseFile(documentId);
  return { success: true };
};
export const moveDocument: LibraryActions['moveDocument'] = async ({ documentId, folderId }) => {
  window.uiContractMoveFile(documentId, folderId ?? null);
  return {
    success: true,
    document: { ...contractDocument(documentId, documentId), folderId: folderId ?? null },
  };
};
export const renameDocument: LibraryActions['renameDocument'] = async ({ documentId, displayName }) => {
  window.uiContractRenamed.push(displayName);
  return { success: true, document: { ...contractDocument(documentId, documentId), displayName } };
};
export const restoreDocument: LibraryActions['restoreDocument'] = unexpectedDocumentAction;
export const createDocumentFolder: FolderActions['createDocumentFolder'] = async (input) => {
  const state = window.uiContractDocumentUpload;
  if (
    state.droppedFolder &&
    input.expectedOrganizationId === 'contract-organization' &&
    state.activeOrganizationId === 'other-organization'
  )
    return { success: false, error: 'organization_changed' };
  return unexpectedDocumentAction();
};
export const moveDocumentFolder: FolderActions['moveDocumentFolder'] = unexpectedDocumentAction;
export const createWorkArtifactSignatureUploadTicket: SignatureActions['createWorkArtifactSignatureUploadTicket'] =
  unexpectedDocumentAction;
export const createPersonnelDocumentUploadTicket: PersonnelActions['createPersonnelDocumentUploadTicket'] =
  unexpectedDocumentAction;
export const finalizePersonnelDocumentUpload: PersonnelActions['finalizePersonnelDocumentUpload'] =
  unexpectedDocumentAction;
export const cleanupPersonnelDocumentUpload: PersonnelActions['cleanupPersonnelDocumentUpload'] =
  unexpectedDocumentAction;

window.uiContractUploadVersion = uploadDocumentVersionDirect;

const CONTRACT_FILE_NAMES = ['angebot.pdf', 'aufmass.pdf', 'abnahme.pdf'];

/** The library upload dialog with three chosen files. */
export function DocumentUploadContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [organizationId, setOrganizationId] = useState('contract-organization');
  useEffect(() => {
    window.uiContractRenderUploadOrganization = setOrganizationId;
  }, []);
  const [items] = useState<DocumentUploadItem[]>(() =>
    CONTRACT_FILE_NAMES.map((name, index) => ({
      id: `contract-upload-${index}`,
      relativePath:
        window.uiContractDocumentUpload.droppedFolder && index === 1 ? `Pläne/${name}` : undefined,
      file: new File([`Inhalt von ${name}`], name, { type: 'application/pdf' }),
    })),
  );
  return (
    <main>
      <output aria-label="Upload-Dialog">{open ? 'offen' : 'geschlossen'}</output>
      <DocumentBatchUploadDialog
        open={open}
        onOpenChange={setOpen}
        items={items}
        allowFolderCreation
        target={{ kind: 'library', folderId: null, expectedOrganizationId: organizationId }}
        onComplete={(failedCount, uploadedDocuments) => {
          window.uiContractDocumentUpload.completions.push({
            failedCount,
            uploaded: uploadedDocuments.map((document) => document.originalFileName),
          });
        }}
      />
    </main>
  );
}

const VERSION_FILE = new File(['Version 2'], 'angebot-v2.pdf', { type: 'application/pdf' });

/**
 * The „Neue Version hochladen“ dialog of the library after one try of one
 * file on the versioned document: the real upload client, the failed row with
 * its reason, and the retry the dialog offers only for a reason another try
 * can fix.
 */
export function DocumentVersionUploadContractFixture(): React.JSX.Element {
  const [row, setRow] = useState<DocumentUploadRow>({
    id: 'contract-version-upload',
    file: VERSION_FILE,
    status: 'uploading',
    progress: 0,
    transferred: null,
  });
  useEffect(() => {
    void uploadDocumentVersionDirect({
      documentId: 'contract-versioned',
      file: VERSION_FILE,
      transferred: null,
    }).then((outcome) =>
      setRow((running) =>
        outcome.status === 'failed'
          ? { ...running, ...failedUploadRow(outcome.reason, outcome.transferred) }
          : { ...running, status: 'done' },
      ),
    );
  }, []);
  return (
    <DocumentUploadDialog
      open
      title="Neue Version hochladen"
      description="Die Datei wird zur aktuellen Version von „Vertrag.pdf“."
      rows={[row]}
      isRunning={row.status === 'uploading'}
      onRetry={() => undefined}
      onCancel={() => undefined}
      onClose={() => undefined}
    />
  );
}

/** The files of one record as the server hands them over; every name but a PDF's is a photo from a phone. */
function useContractFiles(): OrganizationDocument[] {
  const [files, setFiles] = useState<OrganizationDocument[]>(() =>
    (window.uiContractFiles ?? []).map((name) => ({
      ...contractDocument(name, name),
      originalFileName: name.endsWith('.pdf') ? name : 'IMG_4711.jpg',
      mimeType: name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
    })),
  );
  useEffect(() => {
    window.uiContractLoseFile = (name) => setFiles((current) => current.filter((file) => file.id !== name));
    // Drawn before it returns, so a spec can take the file away again right after.
    window.uiContractDeliverFile = (name, documentId) =>
      flushSync(() => setFiles((current) => [contractDocument(documentId, name), ...current]));
  }, []);
  return files;
}

/** The files of a job as its field worker sees them. */
export function JobFilesContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <JobFilesSection jobId="contract-job" documents={useContractFiles()} readOnly={false} />
      </main>
    </BannerProvider>
  );
}

/** The files of a job as the office manages them, or of a project that also links its job's last file directly. */
export function OfficeFilesContractFixture({ project = false }: { project?: boolean }): React.JSX.Element {
  const files = useContractFiles();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    window.uiContractFailFileContext = () => setStale(true);
    window.uiContractAttached = [];
    window.uiContractRenamed = [];
    window.uiContractDeleted = [];
  }, []);
  return (
    <BannerProvider>
      <main>
        <ContextualDocumentsSection
          title="Dokumente & Bilder"
          description="Dateien zu diesem Auftrag."
          bare={!project}
          showCount={!project}
          keepUploadedDocumentsVisible={!project}
          documents={project ? files.slice(-1) : files}
          jobDocumentGroups={
            project
              ? [{ jobId: 'contract-job', jobNumber: null, jobTitle: 'Bad erneuern', documents: files }]
              : []
          }
          documentTarget={
            project
              ? { kind: 'project', projectId: 'contract-project' }
              : { kind: 'job', jobId: 'contract-job' }
          }
          canUpload
          canManage
          retryStale={stale ? async () => setStale(false) : undefined}
        />
      </main>
    </BannerProvider>
  );
}

answerReads({
  'attachable-documents': (input) =>
    window.uiContractFixture === 'office-files'
      ? { success: true, documents: [contractDocument('plan', 'Plan.pdf')], hasMore: false }
      : unexpectedRead('attachable-documents', input),
});
