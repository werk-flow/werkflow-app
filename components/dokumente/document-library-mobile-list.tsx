'use client';

import type { ComponentProps, ReactElement } from 'react';
import { Folder, type LucideIcon } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { formatFileSize } from '@/lib/documents/format';
import {
  DOCUMENT_CATEGORY_LABELS,
  type DocumentFolder,
  type OrganizationDocument,
} from '@/lib/documents/types';
import { formatGermanDate as formatDate } from '@/lib/utils';
import { DocumentArchiveLabel, DocumentOriginLabel } from './document-archive-label';
import {
  getFileIcon,
  getFileTypeLabel,
  getLinkBadges,
  getUploaderName,
  getUserDisplayName,
  summarizeLinks,
} from './document-library-file-labels';
import { getDocumentHref, getFolderHref, shouldUseDefaultLinkBehavior } from './document-library-links';
import {
  DocumentActionsMenu,
  DocumentContextMenuContent,
  FolderActionsMenu,
  FolderContextMenuContent,
} from './document-row-actions';

/** What a folder or document row can do; the table and the phone rows share it. */
export type DocumentLibraryRowActions = {
  onOpenFolder: (folder: DocumentFolder) => void;
  onRenameFolder: (folder: DocumentFolder) => void;
  onMoveFolder: (folder: DocumentFolder) => void;
  onCopyFolder: (folder: DocumentFolder) => void;
  onDeleteFolder: (folder: DocumentFolder) => void;
  onOpenDocument: (document: OrganizationDocument) => void;
  onDetailsDocument: (document: OrganizationDocument) => void;
  onRenameDocument: (document: OrganizationDocument) => void;
  onLinkDocument: (document: OrganizationDocument) => void;
  onMoveDocument: (document: OrganizationDocument) => void;
  onCopyDocument: (document: OrganizationDocument) => void;
  onDeleteDocument: (document: OrganizationDocument) => void;
  onRestoreDocument: (document: OrganizationDocument) => void;
  onPermanentDeleteDocument: (document: OrganizationDocument) => void;
};

type RowLink = NonNullable<ComponentProps<typeof ListResultRow>['link']>;

/**
 * A tap opens the folder or file in place. The address serves a new tab; the library reads it on
 * demand, so fifty rows never prefetch fifty pages.
 */
function rowLink(name: string, href: string, onOpen: () => void): RowLink {
  return {
    href,
    prefetch: false,
    'aria-label': name,
    onClick: (event) => {
      if (shouldUseDefaultLinkBehavior(event)) return;
      event.preventDefault();
      onOpen();
    },
  };
}

/** A phone row's checkbox and the glyph of what the row is. */
function DocumentLibraryRowLead({
  selected,
  label,
  icon: Icon,
  onToggle,
}: {
  selected: boolean;
  label: string;
  icon: LucideIcon;
  onToggle: () => void;
}): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <ListCheckbox
        data-document-selection-circle="true"
        checked={selected}
        aria-label={label}
        onCheckedChange={onToggle}
      />
      <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
    </div>
  );
}

type FolderRowProps = {
  folder: DocumentFolder;
  isSelected: boolean;
  isBusy: boolean;
  rowActions: DocumentLibraryRowActions;
  onToggleSelection: (folderId: string) => void;
};

function DocumentLibraryFolderRow({
  folder,
  isSelected,
  isBusy,
  rowActions,
  onToggleSelection,
}: FolderRowProps) {
  const handlers = {
    onOpen: () => rowActions.onOpenFolder(folder),
    onMove: () => rowActions.onMoveFolder(folder),
    onCopy: () => rowActions.onCopyFolder(folder),
    onRename: () => rowActions.onRenameFolder(folder),
    onDelete: () => rowActions.onDeleteFolder(folder),
  };

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        <div>
          <ListResultRow
            title={folder.name}
            selected={isSelected}
            link={rowLink(folder.name, getFolderHref(folder.id), handlers.onOpen)}
            leading={
              <DocumentLibraryRowLead
                selected={isSelected}
                label={`Ordner ${folder.name} auswählen`}
                icon={Folder}
                onToggle={() => onToggleSelection(folder.id)}
              />
            }
            status={<InlinePending active={isBusy} />}
            subtitle={`Ordner · ${formatDate(folder.createdAt)}`}
            meta={getUserDisplayName(folder.creator)}
            actions={<FolderActionsMenu folder={folder} disabled={isBusy} handlers={handlers} />}
          />
        </div>
      </ContextMenuTrigger>
      <FolderContextMenuContent folder={folder} handlers={handlers} />
    </ContextMenu>
  );
}

type DocumentRowProps = {
  document: OrganizationDocument;
  isSelected: boolean;
  isBusy: boolean;
  isTrashView: boolean;
  rowActions: DocumentLibraryRowActions;
  onToggleSelection: (documentId: string) => void;
};

function DocumentLibraryDocumentRow({
  document,
  isSelected,
  isBusy,
  isTrashView,
  rowActions,
  onToggleSelection,
}: DocumentRowProps) {
  const links = summarizeLinks(getLinkBadges(document));
  const handlers = {
    onOpen: () => rowActions.onOpenDocument(document),
    onDetails: () => rowActions.onDetailsDocument(document),
    onRename: () => rowActions.onRenameDocument(document),
    onLink: () => rowActions.onLinkDocument(document),
    onMove: () => rowActions.onMoveDocument(document),
    onCopy: () => rowActions.onCopyDocument(document),
    onDelete: () => rowActions.onDeleteDocument(document),
    onRestore: () => rowActions.onRestoreDocument(document),
    onPermanentDelete: () => rowActions.onPermanentDeleteDocument(document),
  };

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        <div>
          <ListResultRow
            title={document.displayName}
            selected={isSelected}
            link={rowLink(document.displayName, getDocumentHref(document.id), handlers.onOpen)}
            leading={
              <DocumentLibraryRowLead
                selected={isSelected}
                label={`Datei ${document.displayName} auswählen`}
                icon={getFileIcon(document)}
                onToggle={() => onToggleSelection(document.id)}
              />
            }
            status={<InlinePending active={isBusy} />}
            subtitle={[
              DOCUMENT_CATEGORY_LABELS[document.category],
              formatFileSize(document.sizeBytes),
              formatDate(document.updatedAt),
            ].join(' · ')}
            meta={
              <div className="space-y-0.5 wrap-anywhere">
                <p>
                  {getFileTypeLabel(document)} · {getUploaderName(document)}
                </p>
                {links && <p>{links}</p>}
                <DocumentOriginLabel origin={document.origin} />
                <DocumentArchiveLabel archive={document.archive} />
              </div>
            }
            actions={
              <DocumentActionsMenu
                document={document}
                isTrashView={isTrashView}
                disabled={isBusy}
                handlers={handlers}
              />
            }
          />
        </div>
      </ContextMenuTrigger>
      <DocumentContextMenuContent document={document} isTrashView={isTrashView} handlers={handlers} />
    </ContextMenu>
  );
}

/** The phone rows while the library loads: the lines of a row whose document has one link. */
export function DocumentLibraryMobileListSkeleton() {
  return (
    <div className="divide-y md:hidden">
      {Array.from({ length: 7 }, (_, index) => (
        <ListResultRow
          key={index}
          loading
          title=""
          leading={
            <div className="flex shrink-0 gap-3">
              <Skeleton className="size-4.5" />
              <Skeleton className="size-4" />
            </div>
          }
          subtitle=" "
          meta={<div className="h-8" />}
          actions
        />
      ))}
    </div>
  );
}

type DocumentLibraryMobileListProps = {
  folders: DocumentFolder[];
  documents: OrganizationDocument[];
  selectedFolderIds: Set<string>;
  selectedDocumentIds: Set<string>;
  isTrashView: boolean;
  empty: DocumentLibraryEmpty;
  isItemBusy: (itemId: string) => boolean;
  rowActions: DocumentLibraryRowActions;
  onToggleFolderSelection: (folderId: string) => void;
  onToggleDocumentSelection: (documentId: string) => void;
};

/** The library's folders and documents as rows below the tablet breakpoint. */
export function DocumentLibraryMobileList({
  folders,
  documents,
  selectedFolderIds,
  selectedDocumentIds,
  isTrashView,
  empty,
  isItemBusy,
  rowActions,
  onToggleFolderSelection,
  onToggleDocumentSelection,
}: DocumentLibraryMobileListProps) {
  return (
    <div className="divide-y md:hidden">
      {folders.map((folder) => (
        <DocumentLibraryFolderRow
          key={folder.id}
          folder={folder}
          isSelected={selectedFolderIds.has(folder.id)}
          isBusy={isItemBusy(folder.id)}
          rowActions={rowActions}
          onToggleSelection={onToggleFolderSelection}
        />
      ))}

      {documents.map((document) => (
        <DocumentLibraryDocumentRow
          key={document.id}
          document={document}
          isSelected={selectedDocumentIds.has(document.id)}
          isBusy={isItemBusy(document.id)}
          isTrashView={isTrashView}
          rowActions={rowActions}
          onToggleSelection={onToggleDocumentSelection}
        />
      ))}

      {folders.length === 0 && documents.length === 0 && <DocumentLibraryEmptyState {...empty} />}
    </div>
  );
}

/** Which empty the library shows; `onReset` is set while a search or filter narrows the list. */
export type DocumentLibraryEmpty = {
  trash: boolean;
  inFolder: boolean;
  onReset: (() => void) | null;
  /** Opens the file choice of „Dateien hochladen“. */
  onUpload: () => void;
};

/** The library's empty state on every viewport: an empty source, or a search without a match. */
export function DocumentLibraryEmptyState({
  trash,
  inFolder,
  onReset,
  onUpload,
}: DocumentLibraryEmpty): ReactElement {
  if (onReset)
    return (
      <EmptyState
        title="Keine Dokumente gefunden"
        reason="Zu Suche und Filtern passt kein Dokument."
        onReset={onReset}
      />
    );
  if (trash)
    return (
      <EmptyState
        title="Keine Dokumente im Papierkorb"
        reason="Gelöschte Dokumente landen hier, bevor sie endgültig verschwinden."
        nextStep="Von hier stellst du sie wieder her."
      />
    );
  return (
    <EmptyState
      title="Noch keine Dokumente"
      reason={`${inFolder ? 'In diesem Ordner' : 'In der Ablage'} liegt noch keine Datei. Du kannst Dateien auch in dieses Fenster ziehen.`}
      action={
        <Button variant="outline" onClick={onUpload}>
          Dateien hochladen
        </Button>
      }
    />
  );
}
