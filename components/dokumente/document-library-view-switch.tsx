'use client';

import type { DragEvent } from 'react';
import Link from 'next/link';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { InlinePending } from '@/components/ui/inline-pending';
import type {
  DocumentLibraryCategoryFilter,
  DocumentLibraryLinkFilter,
  DocumentLibraryView,
} from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import { hasInternalRowDrag } from './document-drop-entries';
import { DocumentLibraryViewRow } from './document-library-layout';
import { getViewHref, shouldUseDefaultLinkBehavior } from './document-library-links';
import type { DocumentLocationTarget } from './use-document-library-navigation';

const primaryViewOptions: Array<{
  value: DocumentLibraryView;
  label: string;
}> = [
  { value: 'folders', label: 'Dokumente' },
  { value: 'work', label: 'Verknüpfungen' },
  { value: 'all', label: 'Alle Dateien' },
];
const TRASH_LABEL = 'Papierkorb';

/** The view row while the library loads: the same buttons, so nothing moves when it arrives. */
export function DocumentLibraryViewSwitchSkeleton() {
  return (
    <DocumentLibraryViewRow
      views={primaryViewOptions.map((option) => (
        <ButtonSkeleton key={option.value} size="sm" variant="outline" className="min-w-32">
          {option.label}
        </ButtonSkeleton>
      ))}
      trash={
        <ButtonSkeleton size="sm" variant="outline" className="min-w-32">
          <Trash2 className="size-4" />
          {TRASH_LABEL}
        </ButtonSkeleton>
      }
    />
  );
}

type DocumentLibraryViewSwitchProps = {
  visibleView: DocumentLibraryView;
  searchQuery: string;
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
  /** A document action is running: the trash button shows it. */
  isMutating: boolean;
  isNavigationPending: boolean;
  isTrashDragOver: boolean;
  onNavigate: (target: DocumentLocationTarget) => void;
  onTrashDragOverChange: (isOver: boolean) => void;
  onTrashDrop: (event: DragEvent<HTMLButtonElement>) => void;
};

/** The library's view buttons and the trash button, which is also a drop target for rows. */
export function DocumentLibraryViewSwitch({
  visibleView,
  searchQuery,
  category,
  linkFilter,
  isMutating,
  isNavigationPending,
  isTrashDragOver,
  onNavigate,
  onTrashDragOverChange,
  onTrashDrop,
}: DocumentLibraryViewSwitchProps) {
  return (
    <DocumentLibraryViewRow
      views={primaryViewOptions.map((option) => (
        <Button
          key={option.value}
          asChild
          size="sm"
          variant={visibleView === option.value ? 'selected' : 'outline'}
          className="min-w-32"
        >
          <Link
            href={getViewHref({
              view: option.value,
              searchQuery,
              category,
              linkFilter,
            })}
            onClick={(event) => {
              if (shouldUseDefaultLinkBehavior(event)) return;
              event.preventDefault();
              onNavigate({
                href: getViewHref({
                  view: option.value,
                  searchQuery,
                  category,
                  linkFilter,
                }),
                targetView: option.value,
                targetFolderId: null,
              });
            }}
          >
            {option.label}
          </Link>
        </Button>
      ))}
      trash={
        <DocumentLibraryTrashButton
          visibleView={visibleView}
          searchQuery={searchQuery}
          isMutating={isMutating}
          isNavigationPending={isNavigationPending}
          isTrashDragOver={isTrashDragOver}
          onNavigate={onNavigate}
          onTrashDragOverChange={onTrashDragOverChange}
          onTrashDrop={onTrashDrop}
        />
      }
    />
  );
}

type DocumentLibraryTrashButtonProps = Pick<
  DocumentLibraryViewSwitchProps,
  | 'visibleView'
  | 'searchQuery'
  | 'isMutating'
  | 'isNavigationPending'
  | 'isTrashDragOver'
  | 'onNavigate'
  | 'onTrashDragOverChange'
  | 'onTrashDrop'
>;

/** The trash view button; it also takes dropped table rows. */
function DocumentLibraryTrashButton({
  visibleView,
  searchQuery,
  isMutating,
  isNavigationPending,
  isTrashDragOver,
  onNavigate,
  onTrashDragOverChange,
  onTrashDrop,
}: DocumentLibraryTrashButtonProps) {
  return (
    <Button
      size="sm"
      variant={visibleView === 'trash' ? 'selected' : 'outline'}
      data-document-trash-drop="true"
      disabled={isMutating || isNavigationPending}
      className={cn(
        'min-w-32',
        isTrashDragOver && 'border-destructive bg-destructive-soft text-destructive-soft-foreground',
      )}
      onClick={() => {
        onNavigate({
          href: getViewHref({
            view: 'trash',
            searchQuery,
          }),
          targetView: 'trash',
          targetFolderId: null,
        });
      }}
      onDragOver={(event) => {
        if (!hasInternalRowDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        onTrashDragOverChange(true);
      }}
      onDragEnter={(event) => {
        if (!hasInternalRowDrag(event.dataTransfer)) return;
        event.preventDefault();
        onTrashDragOverChange(true);
      }}
      onDragLeave={() => onTrashDragOverChange(false)}
      onDrop={onTrashDrop}
    >
      {isMutating ? (
        <InlinePending active label="Dokumentaktion wird ausgeführt" />
      ) : (
        <Trash2 className="size-4" />
      )}
      {TRASH_LABEL}
    </Button>
  );
}
