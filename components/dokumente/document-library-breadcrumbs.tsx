'use client';

import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

import type { DragEvent, ReactElement } from 'react';
import Link from 'next/link';

import { Skeleton } from '@/components/ui/skeleton';
import type { DocumentFolder } from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import { getFolderHref, shouldUseDefaultLinkBehavior } from './document-library-links';

const ROW_CLASS = 'mb-2 flex max-md:mt-3 flex-wrap items-center gap-1 text-sm text-muted-foreground';
const CRUMB_CLASS = 'rounded-sm border border-transparent px-2 py-1';

export function DocumentLibraryBreadcrumbsSkeleton(): ReactElement {
  return (
    <div className={ROW_CLASS}>
      <Skeleton className="h-7.5 w-24" />
    </div>
  );
}

/** The path goes with its folder, so the view it leads back to takes the focus. */
function focusCurrentView(link: HTMLElement): void {
  const page = link.closest('[data-pattern="list-page"]');
  const view = page?.querySelector<HTMLElement>('[data-pattern-region="tabs"] [aria-current="page"]');
  view?.focus({ preventScroll: true });
}

type DocumentLibraryBreadcrumbsProps = {
  currentFolderId: string;
  breadcrumbs: DocumentFolder[];
  /** The breadcrumb a dragged row hovers over: a folder id or "root". */
  dropTargetId: string | null;
  onNavigateToFolder: (folderId: string | null) => void;
  onDragOverFolder: (event: DragEvent<HTMLElement>, targetFolderId: string | null) => void;
  onDragLeaveFolder: () => void;
  onDropOnFolder: (event: DragEvent<HTMLElement>, targetFolderId: string | null) => void;
};

/** Path of an opened folder; every crumb navigates and accepts dragged rows. */
export function DocumentLibraryBreadcrumbs({
  currentFolderId,
  breadcrumbs,
  dropTargetId,
  onNavigateToFolder,
  onDragOverFolder,
  onDragLeaveFolder,
  onDropOnFolder,
}: DocumentLibraryBreadcrumbsProps) {
  return (
    <nav aria-label="Ordnerpfad" className={ROW_CLASS}>
      <Link
        href="/dokumente?view=folders"
        data-document-breadcrumb-folder-drop-id="root"
        className={cn(
          PRESS_FEEDBACK_CLASS,
          CRUMB_CLASS,
          'transition-colors hover:bg-hover-ghost hover:text-foreground',
          dropTargetId === 'root' && 'border-primary-text bg-panel text-foreground',
        )}
        onClick={(event) => {
          if (shouldUseDefaultLinkBehavior(event)) return;
          event.preventDefault();
          focusCurrentView(event.currentTarget);
          onNavigateToFolder(null);
        }}
        onDragOver={(event) => onDragOverFolder(event, null)}
        onDragEnter={(event) => onDragOverFolder(event, null)}
        onDragLeave={onDragLeaveFolder}
        onDrop={(event) => onDropOnFolder(event, null)}
      >
        Dokumente
      </Link>
      {breadcrumbs.map((folder) => (
        <span key={folder.id} className="flex items-center gap-1">
          <span>/</span>
          <Link
            href={getFolderHref(folder.id)}
            data-document-breadcrumb-folder-drop-id={folder.id}
            className={cn(
              PRESS_FEEDBACK_CLASS,
              CRUMB_CLASS,
              'transition-colors hover:bg-hover-ghost hover:text-foreground',
              currentFolderId === folder.id && 'bg-accent text-foreground cursor-not-allowed',
              dropTargetId === folder.id && 'border-primary-text bg-panel text-foreground',
            )}
            onClick={(event) => {
              if (shouldUseDefaultLinkBehavior(event)) return;
              event.preventDefault();
              onNavigateToFolder(folder.id);
            }}
            onDragOver={(event) => onDragOverFolder(event, folder.id)}
            onDragEnter={(event) => onDragOverFolder(event, folder.id)}
            onDragLeave={onDragLeaveFolder}
            onDrop={(event) => onDropOnFolder(event, folder.id)}
          >
            {folder.name}
          </Link>
        </span>
      ))}
    </nav>
  );
}
