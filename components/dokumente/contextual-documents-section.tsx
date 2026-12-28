'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { formatGermanDate as formatDate } from '@/lib/utils';
import { formatFileSize } from '@/lib/documents/format';
import { useCallback, type ReactElement } from 'react';
import { ChevronRight, FileText, ImageIcon } from 'lucide-react';

import { InlinePending } from '@/components/ui/inline-pending';
import { KindIcon } from '@/components/ui/kind-icon';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import {
  DOCUMENT_CATEGORY_LABELS,
  type DocumentContextTarget,
  type OrganizationDocument,
  type ProjectJobDocumentGroup,
} from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import { ContextualDocumentsEmptyState } from './contextual-documents-empty-state';
import { ContextualDocumentRowMenu } from './contextual-documents-row-menu';
import {
  useContextualDocumentsSectionState,
  type ContextualDocumentsSectionState,
  type DocumentRowProps,
  type SharedDocumentRowProps,
} from './contextual-documents-section-state';
import { ContextualDocumentsToolbar } from './contextual-documents-toolbar';
import {
  ContextualDocumentsFrame,
  ContextualDocumentRowFrame,
  CONTEXTUAL_DOCUMENT_LIST_CLASS,
  CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD,
} from './contextual-documents-layout';

// Every dialog of the section needs signal, and the field worker's job list prefetches the
// job page's code, so a static import put them all into every field cold start
// (`lab.field.cold-start`). They download on the first intent inside the section: a pointer
// movement, a press or focus. A pointer enter is none: the section appears under the pointer
// that opened the page (`lab.office.job-open`).
const lazyUploadDialog = lazyDialog(() =>
  import('./document-upload-dialog').then((mod) => mod.DocumentBatchUploadDialog),
);
const lazyViewerDialog = lazyDialog(() =>
  import('./document-viewer-dialog').then((mod) => mod.DocumentViewerDialog),
);
const lazyLinkDialog = lazyDialog(() =>
  import('./document-link-dialog').then((mod) => mod.DocumentLinkDialog),
);
const lazyAttachDialog = lazyDialog(() =>
  import('./attach-document-dialog').then((mod) => mod.AttachDocumentDialog),
);
const lazyRenameDialog = lazyDialog(() =>
  import('./contextual-documents-rename-dialog').then((mod) => mod.ContextualDocumentsRenameDialog),
);
const lazyDeleteDialog = lazyDialog(() =>
  import('./contextual-documents-delete-dialog').then((mod) => mod.ContextualDocumentsDeleteDialog),
);

/** The section's intent handlers, which download only the dialogs this person can open. */
export function documentDialogIntent({
  canUpload,
  canManage,
  canAttach,
}: Record<'canUpload' | 'canManage' | 'canAttach', boolean>) {
  const preload = (): void => {
    lazyViewerDialog.preload();
    if (canUpload) lazyUploadDialog.preload();
    if (canManage) {
      lazyLinkDialog.preload();
      lazyRenameDialog.preload();
      lazyDeleteDialog.preload();
    }
    if (canAttach) lazyAttachDialog.preload();
  };
  return { onPointerMove: preload, onPointerDown: preload, onFocusCapture: preload };
}

type ContextualDocumentsSectionProps = {
  title: string;
  description?: string;
  /** One group of a record among others, without the card. */
  bare?: boolean;
  documents: OrganizationDocument[];
  jobDocumentGroups?: ProjectJobDocumentGroup[];
  documentTarget: DocumentContextTarget;
  contextLabel?: string;
  canUpload: boolean;
  canManage: boolean;
  emphasizeUpload?: boolean;
  keepUploadedDocumentsVisible?: boolean;
  showCount?: boolean;
  /** A failed parent read temporarily locks changes without revoking file permissions. */
  retryStale?: (() => Promise<void>) | undefined;
};

/** An image file: it has a picture to show, whatever category it was filed under. */
export function isPhoto(document: OrganizationDocument): boolean {
  return document.mimeType?.startsWith('image/') ?? false;
}

/** Category, size, date and links of a file, as its row and its photo tile's name say them. */
export function documentFacts(document: OrganizationDocument): string {
  const links = document.links.length > 1 ? ` · ${document.links.length} Verknüpfungen` : '';
  return `${DOCUMENT_CATEGORY_LABELS[document.category]} · ${formatFileSize(document.sizeBytes)} · ${formatDate(document.updatedAt)}${links}`;
}

/**
 * A file's own focus key, and the key that takes the focus of its dialogs when the file is gone: the
 * next file's, or the one before the last. An only file has none, so its section's heading takes it.
 * A project can show one file twice, itself and under a job, so a job's group names its job.
 */
export function documentFocus(
  documents: OrganizationDocument[],
  index: number,
  jobId = '',
): Record<'focusKey' | 'focusReturn', string | undefined> {
  const keyOf = (document: OrganizationDocument | undefined) => document && `file:${jobId}:${document.id}`;
  return {
    focusKey: keyOf(documents[index]),
    focusReturn: keyOf(documents[index + 1] ?? documents[index - 1]),
  };
}

function DocumentRow({
  indented = false,
  focusKey,
  focusReturn,
  ...menuProps
}: DocumentRowProps & ReturnType<typeof documentFocus>) {
  const { document, isBusy, onOpen } = menuProps;
  return (
    <ContextualDocumentRowFrame indented={indented} rowId={document.id} focusReturn={focusReturn}>
      <PlainButton
        type="button"
        data-focus-key={focusKey}
        onClick={() => onOpen(document)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <KindIcon action={isPhoto(document) ? ImageIcon : FileText} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">{document.displayName}</span>
            <InlinePending active={isBusy} />
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{documentFacts(document)}</span>
        </span>
      </PlainButton>

      <ContextualDocumentRowMenu {...menuProps} />
    </ContextualDocumentRowFrame>
  );
}

export function ContextualDocumentList({
  documents,
  isBusy,
  rowProps,
}: {
  documents: OrganizationDocument[];
  isBusy: (documentId: string) => boolean;
  rowProps: SharedDocumentRowProps;
}): ReactElement {
  return (
    <div className={CONTEXTUAL_DOCUMENT_LIST_CLASS}>
      {documents.map((document, index) => (
        <DocumentRow
          key={document.id}
          document={document}
          isBusy={isBusy(document.id)}
          {...documentFocus(documents, index)}
          {...rowProps}
        />
      ))}
    </div>
  );
}

/** A project's own documents, followed by its jobs as expandable groups. */
function ContextualProjectDocumentGroups({
  documents,
  jobDocumentGroups,
  expandedJobGroups,
  onToggleJobGroup,
  isBusy,
  rowProps,
}: {
  documents: OrganizationDocument[];
  jobDocumentGroups: ProjectJobDocumentGroup[];
  expandedJobGroups: Set<string>;
  onToggleJobGroup: (jobId: string) => void;
  isBusy: (documentId: string) => boolean;
  rowProps: SharedDocumentRowProps;
}): ReactElement {
  return (
    <div className="space-y-3">
      {documents.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Projektdateien
          </p>
          <ContextualDocumentList documents={documents} isBusy={isBusy} rowProps={rowProps} />
        </div>
      )}

      {jobDocumentGroups.map((group) => {
        const isExpanded = expandedJobGroups.has(group.jobId);
        const jobLabel = group.jobNumber ? `${group.jobNumber} · ${group.jobTitle}` : group.jobTitle;

        return (
          <div key={group.jobId} className="rounded-md border">
            <PlainButton
              type="button"
              onClick={() => onToggleJobGroup(group.jobId)}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-hover"
            >
              <ChevronRight
                className={cn(
                  'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                  isExpanded && 'rotate-90',
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{jobLabel}</span>
                <span className="block text-xs text-muted-foreground">
                  {group.documents.length} {group.documents.length === 1 ? 'Datei' : 'Dateien'}
                </span>
              </span>
            </PlainButton>
            {isExpanded && (
              <div className="divide-y border-t">
                {group.documents.map((document, index) => (
                  <DocumentRow
                    key={document.id}
                    document={document}
                    isBusy={isBusy(document.id)}
                    indented
                    {...documentFocus(group.documents, index, group.jobId)}
                    {...rowProps}
                    context={{ jobId: group.jobId }}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

type ContextualDocumentsSectionToolbarProps = {
  section: ContextualDocumentsSectionState;
  emphasizeUpload: boolean;
};

function ContextualDocumentsSectionToolbar({
  section,
  emphasizeUpload,
}: ContextualDocumentsSectionToolbarProps) {
  const uploadWaiting = lazyUploadDialog.useWaiting(section.uploads.uploadDialogOpen);
  const attachWaiting = lazyAttachDialog.useWaiting(section.attachDialogOpen);
  return (
    <ContextualDocumentsToolbar
      canAttach={section.attachTarget !== null}
      emphasizeUpload={emphasizeUpload}
      uploadPending={uploadWaiting}
      attachPending={attachWaiting}
      fileInputRef={section.uploads.fileInputRef}
      onAttach={() => section.setAttachDialogOpen(true)}
      onFilesSelected={section.uploads.handleUpload}
    />
  );
}

/** Whether the upload dialog still downloads, and which rows wait for a dialog or their own action. */
export function useDocumentDialogWaits(section: ContextualDocumentsSectionState) {
  const uploadWaiting = lazyUploadDialog.useWaiting(section.uploads.uploadDialogOpen);
  // A row whose dialog still downloads shows the row's own pending mark.
  const waiting = [
    lazyViewerDialog.useWaiting(!!section.viewerDocument) && section.viewerDocument,
    lazyLinkDialog.useWaiting(!!section.linkDialogDocument) && section.linkDialogDocument,
    lazyRenameDialog.useWaiting(!!section.rowActions.renameDocument) && section.rowActions.renameDocument,
    lazyDeleteDialog.useWaiting(!!section.deleteDocumentTarget) && section.deleteDocumentTarget,
  ];
  const isRowBusy = (documentId: string): boolean =>
    section.isBusy(documentId) || waiting.some((document) => document && document.id === documentId);
  return { uploadWaiting, isRowBusy };
}

type ContextualDocumentsListingProps = {
  section: ContextualDocumentsSectionState;
  jobDocumentGroups: ProjectJobDocumentGroup[];
  canUpload: boolean;
  contextLabel: string | undefined;
};

function ContextualDocumentsListing({
  section,
  jobDocumentGroups,
  canUpload,
  contextLabel,
}: ContextualDocumentsListingProps): ReactElement {
  const { context, displayedDocuments, rowProps } = section;
  const { isRowBusy: isBusy } = useDocumentDialogWaits(section);
  if (section.totalDocumentCount === 0) {
    return (
      <ContextualDocumentsEmptyState
        canUpload={canUpload}
        canAttach={section.attachTarget !== null}
        context={context}
        contextLabel={contextLabel}
      />
    );
  }
  if (context.projectId) {
    return (
      <ContextualProjectDocumentGroups
        documents={displayedDocuments}
        jobDocumentGroups={jobDocumentGroups}
        expandedJobGroups={section.expandedJobGroups}
        onToggleJobGroup={section.toggleJobGroup}
        isBusy={isBusy}
        rowProps={rowProps}
      />
    );
  }
  return <ContextualDocumentList documents={displayedDocuments} isBusy={isBusy} rowProps={rowProps} />;
}

type DocumentReadDialogsProps = {
  section: ContextualDocumentsSectionState;
  documentTarget: DocumentContextTarget;
};

/** The dialogs of everyone who sees the files: the upload and the viewer. */
export function DocumentReadDialogs({ section, documentTarget }: DocumentReadDialogsProps) {
  const { uploads, showFeedback, setViewerDocument } = section;
  // Stable close handlers: a lazy dialog's wait restarts when its handler changes.
  const closeViewer = useCallback(
    (open: boolean) => {
      if (!open) setViewerDocument(null);
    },
    [setViewerDocument],
  );
  return (
    <>
      <lazyUploadDialog.Dialog
        open={uploads.uploadDialogOpen}
        onOpenChange={uploads.setUploadDialogOpen}
        items={uploads.uploadItems}
        target={documentTarget}
        onComplete={(failedCount, uploadedDocuments) => {
          if (failedCount > 0) {
            showFeedback('error', `${failedCount} Datei(en) konnten nicht hochgeladen werden.`);
          }
          uploads.handleUploadFinished(uploadedDocuments);
        }}
      />

      <lazyViewerDialog.Dialog
        document={section.viewerDocument}
        open={!!section.viewerDocument}
        onOpenChange={closeViewer}
      />
    </>
  );
}

type DocumentManageDialogsProps = {
  retryStale: ContextualDocumentsSectionProps['retryStale'];
  section: ContextualDocumentsSectionState;
  contextLabel: string | undefined;
};

/** The dialogs of a person who manages the files: links, name, trash and attaching. */
function DocumentManageDialogs({ section, contextLabel, retryStale }: DocumentManageDialogsProps) {
  const { attachTarget, rowActions, setLinkDialogDocument, setDeleteDocumentTarget } = section;
  const { cancelRename } = rowActions;
  const closeLinks = useCallback(
    (open: boolean) => {
      if (!open) setLinkDialogDocument(null);
    },
    [setLinkDialogDocument],
  );
  const closeRename = useCallback(
    (open: boolean) => {
      if (!open) cancelRename();
    },
    [cancelRename],
  );
  const closeDelete = useCallback(
    (open: boolean) => {
      if (!open) setDeleteDocumentTarget(null);
    },
    [setDeleteDocumentTarget],
  );
  return (
    <>
      <lazyLinkDialog.Dialog
        key={section.linkDialogDocument?.id ?? 'closed-context-link-dialog'}
        document={section.linkDialogDocument}
        retryStale={retryStale}
        open={!!section.linkDialogDocument}
        onOpenChange={closeLinks}
        onComplete={section.showFeedback}
      />

      <lazyRenameDialog.Dialog
        retryStale={retryStale}
        open={!!rowActions.renameDocument}
        onOpenChange={closeRename}
        value={rowActions.renameValue}
        error={rowActions.renameError}
        isPending={section.isRenamePending}
        onValueChange={rowActions.setRenameValue}
        onSubmit={rowActions.handleRenameConfirm}
      />

      <lazyDeleteDialog.Dialog
        target={section.deleteDocumentTarget}
        retryStale={retryStale}
        open={!!section.deleteDocumentTarget}
        onOpenChange={closeDelete}
        onConfirm={rowActions.handleTrash}
      />

      {attachTarget && (
        <lazyAttachDialog.Dialog
          open={section.attachDialogOpen}
          onOpenChange={section.setAttachDialogOpen}
          targetType={attachTarget.targetType}
          targetId={attachTarget.targetId}
          targetLabel={contextLabel}
          onAttached={section.showFeedback}
          retryStale={retryStale}
        />
      )}
    </>
  );
}

export function ContextualDocumentsSection({
  title,
  description,
  bare = false,
  documents,
  jobDocumentGroups = [],
  documentTarget,
  contextLabel,
  canUpload: uploadAllowed,
  canManage,
  retryStale,
  emphasizeUpload = CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD,
  keepUploadedDocumentsVisible = false,
  showCount = false,
}: ContextualDocumentsSectionProps): ReactElement {
  const canUpload = uploadAllowed && !retryStale;
  const section = useContextualDocumentsSectionState({
    documents,
    jobDocumentGroups,
    documentTarget,
    canUpload,
    canManage,
    stale: Boolean(retryStale),
    keepUploadedDocumentsVisible,
  });

  return (
    <ContextualDocumentsFrame
      data-testid="contextual-documents-section"
      title={showCount ? `${title} (${section.totalDocumentCount})` : title}
      description={description}
      bare={bare}
      actions={
        canUpload ? (
          <ContextualDocumentsSectionToolbar section={section} emphasizeUpload={emphasizeUpload} />
        ) : undefined
      }
      className={cn(section.isDragActive && 'border-primary-text bg-panel')}
      onDragOver={section.handleDragOver}
      onDragLeave={() => section.setIsDragActive(false)}
      onDrop={section.handleDrop}
      {...documentDialogIntent({ canUpload, canManage, canAttach: section.attachTarget !== null })}
    >
      <ContextualDocumentsListing
        section={section}
        jobDocumentGroups={jobDocumentGroups}
        canUpload={canUpload}
        contextLabel={contextLabel}
      />

      <DocumentReadDialogs section={section} documentTarget={documentTarget} />
      {canManage && (
        <DocumentManageDialogs section={section} contextLabel={contextLabel} retryStale={retryStale} />
      )}
    </ContextualDocumentsFrame>
  );
}
