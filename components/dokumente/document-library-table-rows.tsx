'use client';

import { Badge } from '@/components/ui/badge';
import { PlainButton } from '@/components/ui/plain-button';
import { formatGermanDate as formatDate } from '@/lib/utils';
import { formatFileSize } from '@/lib/documents/format';
import {
  createElement,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Folder } from 'lucide-react';

import { DROP_TARGET_FILL_CLASS } from '@/components/shared/list-drop-surface';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { DocumentFolder, OrganizationDocument } from '@/lib/documents/types';
import { DocumentPreviewButton, type DocumentRowPreview } from './document-library-preview';
import {
  DocumentActionsMenu,
  DocumentContextMenuContent,
  FolderActionsMenu,
  FolderContextMenuContent,
  MultiSelectionContextMenuContent,
  type DocumentActionHandlers,
  type FolderActionHandlers,
} from './document-row-actions';
import { DocumentArchiveLabel, DocumentOriginLabel } from './document-archive-label';
import {
  getFileIcon,
  getFileTypeLabel,
  getLinkBadges,
  getUploaderName,
  getUserDisplayName,
} from './document-library-file-labels';

// State tints layered on top of the `select` interaction: the row's hover
// itself comes only from `interactive="select"`. A selected row keeps its
// tint under the pointer; while a drag dims or targets a row, the row is not
// interactive, so neither hover nor press covers that state.
const ROW_DRAG_CLASS = {
  dimmed: 'cursor-not-allowed opacity-45 saturate-50',
  target: cn(DROP_TARGET_FILL_CLASS, 'outline outline-primary-text'),
};

// A mouse sees the row menu on hover or keyboard focus; touch always sees it. A selected row keeps it, so it
// stays while its menu is open.
export const ROW_MENU_REVEAL_CLASS =
  'sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 sm:group-hover:opacity-100 group-has-focus-visible:opacity-100';

const ROW_NAME_CLASS = 'flex max-w-full items-center gap-2 text-left text-sm font-semibold';

/** What a folder row and a document row share: selection, pending and drag wiring. */
export type DocumentLibraryTableRowProps = {
  isSelected: boolean;
  /** More than one visible row is selected: a selected row offers the batch menu. */
  hasMultiSelection: boolean;
  isPending: boolean;
  isItemPending: boolean;
  rowRef: (node: HTMLTableRowElement | null) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLTableRowElement>) => void;
  onSelectionClick: (event: MouseEvent<HTMLTableRowElement>) => void;
  onToggleSelection: () => void;
  onClearSelection: () => void;
  /** Opening the row menu of a row outside a multi-selection selects only that row. */
  onActionsMenuOpenChange: () => void;
  onBatchMoveSelection: () => void;
  onBatchCopySelection: () => void;
  onBatchDeleteSelection: () => void;
};

function handleRowContextMenu(event: MouseEvent<HTMLTableRowElement>): void {
  event.stopPropagation();
}

/** The checkbox acts alone: its click selects no single row, its double click opens nothing. */
function stopRowGesture(event: MouseEvent<HTMLButtonElement>): void {
  event.stopPropagation();
}

type DocumentLibraryTableRowShellProps = DocumentLibraryTableRowProps & {
  /** A folder row's id: the row is a drop target for that folder. */
  folderDropId?: string;
  /** A drag dims this row or would land on it. */
  drag: 'dimmed' | 'target' | undefined;
  selectionLabel: string;
  icon: ReactNode;
  name: string;
  /** Type and links, under the name until the screen has room for their columns. */
  summary: string;
  /** How many further links the summary leaves out; it stays whole where the summary is cut. */
  moreLinks?: number;
  /** More lines under the name, such as the document's archive state. */
  detail?: ReactNode;
  uploadedBy: string;
  date: string;
  /** Null for a folder. */
  size: string | null;
  type: string;
  links: ReactNode;
  onOpen: () => void;
  /** The preview beside the table shows this row. */
  isPreviewed?: boolean;
  /** The row's actions menu in the last cell. */
  actionsMenu: ReactNode;
  /** The context menu of this one row, shown unless it is part of a multi-selection. */
  singleItemMenu: ReactNode;
};

function RowCheckbox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}): ReactElement {
  return (
    <ListCheckbox
      data-table-interactive="true"
      data-document-selection-circle="true"
      checked={checked}
      aria-label={label}
      onCheckedChange={onToggle}
      onClick={stopRowGesture}
      onDoubleClick={stopRowGesture}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}

/**
 * A row's name with its glyph, its second line and the item's own lines below. The name opens the item;
 * a row that opens nothing passes no `onOpen`.
 */
export function RowIdentity({
  icon,
  name,
  summary,
  moreLinks = 0,
  wideSummary,
  detail,
  isItemPending = false,
  onOpen,
}: Pick<DocumentLibraryTableRowShellProps, 'name' | 'summary' | 'moreLinks' | 'detail'> & {
  icon?: ReactNode;
  /** The second line once the type and links have their own columns, where something is left to say. */
  wideSummary?: string;
  isItemPending?: boolean;
  onOpen?: () => void;
}): ReactElement {
  const title = (
    <>
      {icon}
      <span className="truncate" title={name}>
        {name}
      </span>
      <InlinePending active={isItemPending} />
    </>
  );
  return (
    <>
      {onOpen ? (
        <PlainButton
          type="button"
          data-table-interactive="true"
          className={cn(ROW_NAME_CLASS, 'hover:underline')}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          {title}
        </PlainButton>
      ) : (
        <div className={ROW_NAME_CLASS}>{title}</div>
      )}
      <div className={cn('space-y-0.5 text-xs text-muted-foreground', icon && 'pl-6')}>
        <p className="flex gap-1 @6xl:hidden" title={summary}>
          <span className="truncate">{summary}</span>
          {moreLinks > 0 && <span className="shrink-0">+{moreLinks}</span>}
        </p>
        {wideSummary && (
          <p className="hidden truncate @6xl:block" title={wideSummary}>
            {wideSummary}
          </p>
        )}
        {detail}
      </div>
    </>
  );
}

/** The cells every list of the library's files shares. */
export function DateSizeAndType({
  date,
  size,
  type,
}: Pick<DocumentLibraryTableRowShellProps, 'date' | 'size' | 'type'>): ReactElement {
  return (
    <>
      <TableCell>
        <span className="tabular-nums whitespace-nowrap">{date}</span>
      </TableCell>
      <TableCell numeric className="hidden lg:table-cell">
        {size}
      </TableCell>
      <TableCell className="hidden @6xl:table-cell">{type}</TableCell>
    </>
  );
}

function RowFacts({
  uploadedBy,
  links,
  ...facts
}: Pick<DocumentLibraryTableRowShellProps, 'uploadedBy' | 'date' | 'size' | 'type' | 'links'>): ReactElement {
  return (
    <>
      <TableCell className="hidden truncate lg:table-cell" title={uploadedBy}>
        {uploadedBy}
      </TableCell>
      <DateSizeAndType {...facts} />
      <TableCell className="hidden @6xl:table-cell">{links}</TableCell>
    </>
  );
}

function documentRowState(selected: boolean, previewed: boolean): 'selected' | 'open' | undefined {
  if (selected) return 'selected';
  return previewed ? 'open' : undefined;
}

/** A folder or document table row: selection, name, context menu and drag wiring around its cells. */
function DocumentLibraryTableRowShell({
  folderDropId,
  drag,
  selectionLabel,
  icon,
  name,
  summary,
  moreLinks = 0,
  detail,
  uploadedBy,
  date,
  size,
  type,
  links,
  onOpen,
  isPreviewed = false,
  actionsMenu,
  singleItemMenu,
  isSelected,
  hasMultiSelection,
  isItemPending,
  rowRef,
  onPointerDown,
  onSelectionClick,
  onToggleSelection,
  onClearSelection,
  ...batch
}: DocumentLibraryTableRowShellProps): ReactElement {
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        <TableRow
          ref={rowRef}
          // The context menu writes its own state on the row; the fill needs the row's. A drop target
          // shows the drop tint instead.
          data-state={documentRowState(isSelected && drag !== 'target', isPreviewed)}
          data-document-selection-preserve="true"
          data-document-table-folder-drop-id={folderDropId}
          interactive={drag ? undefined : 'select'}
          className={drag && ROW_DRAG_CLASS[drag]}
          onPointerDown={onPointerDown}
          onClick={onSelectionClick}
          onDoubleClick={() => onOpen()}
          onContextMenu={handleRowContextMenu}
        >
          <TableCell className="pr-0">
            <RowCheckbox checked={isSelected} label={selectionLabel} onToggle={onToggleSelection} />
          </TableCell>
          <TableCell identity>
            <RowIdentity
              icon={icon}
              name={name}
              summary={summary}
              moreLinks={moreLinks}
              detail={detail}
              isItemPending={isItemPending}
              onOpen={() => {
                onClearSelection();
                onOpen();
              }}
            />
          </TableCell>
          <RowFacts uploadedBy={uploadedBy} date={date} size={size} type={type} links={links} />
          <TableActionsCell
            className={isSelected || isPreviewed || isItemPending ? undefined : ROW_MENU_REVEAL_CLASS}
          >
            {actionsMenu}
          </TableActionsCell>
        </TableRow>
      </ContextMenuTrigger>
      {hasMultiSelection && isSelected ? (
        <MultiSelectionContextMenuContent
          onMove={batch.onBatchMoveSelection}
          onCopy={batch.onBatchCopySelection}
          onDelete={batch.onBatchDeleteSelection}
        />
      ) : (
        singleItemMenu
      )}
    </ContextMenu>
  );
}

export function DocumentLibraryTableFolderRow({
  folder,
  isDropTarget,
  handlers,
  ...rowProps
}: DocumentLibraryTableRowProps & {
  folder: DocumentFolder;
  isDropTarget: boolean;
  handlers: FolderActionHandlers;
}): ReactElement {
  return (
    <DocumentLibraryTableRowShell
      {...rowProps}
      folderDropId={folder.id}
      drag={isDropTarget ? 'target' : undefined}
      selectionLabel={`Ordner ${folder.name} auswählen`}
      icon={<Folder className="size-4 shrink-0 text-muted-foreground" />}
      name={folder.name}
      onOpen={handlers.onOpen}
      actionsMenu={
        <FolderActionsMenu
          folder={folder}
          disabled={rowProps.isPending || rowProps.isItemPending}
          handlers={handlers}
          onOpenChange={rowProps.onActionsMenuOpenChange}
        />
      }
      singleItemMenu={<FolderContextMenuContent folder={folder} handlers={handlers} />}
      summary="Ordner"
      uploadedBy={getUserDisplayName(folder.creator)}
      date={formatDate(folder.createdAt)}
      size={null}
      type="Ordner"
      links="–"
    />
  );
}

/** The first two links of a document plus the count of the rest; the details list them all. */
function DocumentLinkBadges({ links }: { links: string[] }): ReactNode {
  if (links.length === 0) return '–';
  return (
    <div className="flex gap-1">
      {links.slice(0, 2).map((link, index) => (
        <Badge
          key={link}
          variant="tint"
          // The first link is the one to read: the second gives way.
          className={index === 0 ? 'max-w-4/5' : 'min-w-0 shrink'}
          title={link}
        >
          <span className="truncate">{link}</span>
        </Badge>
      ))}
      {links.length > 2 && <Badge variant="muted">+{links.length - 2}</Badge>}
    </div>
  );
}

export function DocumentLibraryTableDocumentRow({
  document,
  isTrashView,
  isDragActive,
  preview,
  handlers,
  ...rowProps
}: DocumentLibraryTableRowProps & {
  document: OrganizationDocument;
  isTrashView: boolean;
  /** Any row is being dragged: document rows are no drop target and dim. */
  isDragActive: boolean;
  preview: DocumentRowPreview;
  handlers: DocumentActionHandlers;
}): ReactElement {
  const type = getFileTypeLabel(document);
  const links = getLinkBadges(document);
  return (
    <DocumentLibraryTableRowShell
      {...rowProps}
      drag={isDragActive ? 'dimmed' : undefined}
      selectionLabel={`Datei ${document.displayName} auswählen`}
      icon={createElement(getFileIcon(document), {
        className: 'size-4 shrink-0 text-muted-foreground',
      })}
      name={document.displayName}
      summary={[type, links[0]].filter(Boolean).join(' · ')}
      moreLinks={links.length - 1}
      detail={
        <>
          <DocumentOriginLabel origin={document.origin} />
          <DocumentArchiveLabel archive={document.archive} besidePreview={preview.beside} />
        </>
      }
      uploadedBy={getUploaderName(document)}
      date={formatDate(document.updatedAt)}
      size={formatFileSize(document.sizeBytes)}
      type={type}
      links={<DocumentLinkBadges links={links} />}
      onOpen={handlers.onOpen}
      isPreviewed={preview.open}
      actionsMenu={
        <>
          <DocumentActionsMenu
            document={document}
            isTrashView={isTrashView}
            disabled={rowProps.isPending || rowProps.isItemPending}
            handlers={handlers}
            onOpenChange={rowProps.onActionsMenuOpenChange}
          />
          <DocumentPreviewButton name={document.displayName} preview={preview} />
        </>
      }
      singleItemMenu={
        <DocumentContextMenuContent document={document} isTrashView={isTrashView} handlers={handlers} />
      }
    />
  );
}
