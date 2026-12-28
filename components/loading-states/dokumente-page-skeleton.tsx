'use client';

import { DocumentLibraryBreadcrumbsSkeleton } from '@/components/dokumente/document-library-breadcrumbs';
import {
  DOCUMENT_PRIMARY,
  DocumentLibraryFrame,
  viewTakesUploads,
} from '@/components/dokumente/document-library-frame';
import { DocumentTableSkeleton } from '@/components/dokumente/document-library-columns';
import { DocumentTrashSkeleton } from '@/components/dokumente/document-library-view-switch';
import { WorkContextSkeleton } from '@/components/dokumente/document-work-context-columns';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import type { DocumentLibraryView } from '@/lib/documents/types';

export function DokumenteTabContentSkeleton({ view }: { view: DocumentLibraryView }) {
  return view === 'work' ? <WorkContextSkeleton /> : <DocumentTableSkeleton />;
}

export function DokumentePageSkeleton({
  view = 'folders',
  inFolder = false,
}: {
  view?: DocumentLibraryView;
  inFolder?: boolean;
}) {
  return (
    <ListPageSkeleton
      title="Dokumente"
      primary={
        viewTakesUploads(view)
          ? DOCUMENT_PRIMARY
          : { ...DOCUMENT_PRIMARY, kind: 'menu', disabled: true, menu: () => null }
      }
    >
      <DocumentLibraryFrame
        jump={<DocumentTrashSkeleton />}
        notice={inFolder && <DocumentLibraryBreadcrumbsSkeleton />}
        results={{ kind: 'loading', skeleton: <DokumenteTabContentSkeleton view={view} /> }}
      />
    </ListPageSkeleton>
  );
}
