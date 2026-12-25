'use client';

import type { ReactElement } from 'react';
import { Trash2 } from 'lucide-react';

import type { LinkTab } from '@/components/shared/area-nav';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { InlinePending } from '@/components/ui/inline-pending';
import type { DocumentLibraryCategoryFilter, DocumentLibraryLinkFilter } from '@/lib/documents/types';
import { hasInternalRowDrag } from './document-drop-entries';
import { DOCUMENT_VIEWS } from './document-library-frame';
import { getViewHref, shouldUseDefaultLinkBehavior } from './document-library-links';
import type { DocumentLibrary } from './use-document-library';

/** The views keep real addresses, so each opens in a new tab too. */
export function documentViewLinks({
  navigation,
  category,
  linkFilter,
}: Pick<DocumentLibrary, 'navigation'> & {
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
}): LinkTab[] {
  const { searchQuery, visibleView, navigateToDocumentLocation } = navigation;
  return DOCUMENT_VIEWS.map(({ value, label }) => {
    const href = getViewHref({ view: value, searchQuery, category, linkFilter });
    return {
      href,
      label,
      active: visibleView === value,
      onClick: (event) => {
        if (shouldUseDefaultLinkBehavior(event)) return;
        event.preventDefault();
        navigateToDocumentLocation({ href, targetView: value, targetFolderId: null });
      },
    };
  });
}

const TRASH_LABEL = <span className="max-md:sr-only">Papierkorb</span>;

export function DocumentTrashSkeleton(): ReactElement {
  return (
    <div className="mb-1 ml-3">
      <ButtonSkeleton size="sm" variant="outline">
        <Trash2 />
        {TRASH_LABEL}
      </ButtonSkeleton>
    </div>
  );
}

/** Opens the deleted files, and takes dropped table rows. */
export function DocumentLibraryTrashButton({
  library: { navigation, dropTargets, isMutating },
}: {
  library: Pick<DocumentLibrary, 'navigation' | 'dropTargets' | 'isMutating'>;
}): ReactElement {
  const { searchQuery, visibleView, isNavigationPending, navigateToDocumentLocation } = navigation;
  const { isTrashDragOver, setIsTrashDragOver, handleTrashDrop } = dropTargets;
  return (
    <div className="mb-1 ml-3">
      <Button
        type="button"
        size="sm"
        variant={visibleView === 'trash' ? 'selected' : 'outline'}
        data-document-trash-drop="true"
        disabled={isMutating || isNavigationPending}
        className={
          isTrashDragOver
            ? 'border-destructive bg-destructive-soft text-destructive-soft-foreground'
            : undefined
        }
        onClick={() =>
          navigateToDocumentLocation({
            href: getViewHref({ view: 'trash', searchQuery }),
            targetView: 'trash',
            targetFolderId: null,
          })
        }
        onDragOver={(event) => {
          if (!hasInternalRowDrag(event.dataTransfer)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setIsTrashDragOver(true);
        }}
        onDragEnter={(event) => {
          if (!hasInternalRowDrag(event.dataTransfer)) return;
          event.preventDefault();
          setIsTrashDragOver(true);
        }}
        onDragLeave={() => setIsTrashDragOver(false)}
        onDrop={handleTrashDrop}
      >
        {isMutating ? <InlinePending active label="Dokumentaktion wird ausgeführt" /> : <Trash2 />}
        {TRASH_LABEL}
      </Button>
    </div>
  );
}
