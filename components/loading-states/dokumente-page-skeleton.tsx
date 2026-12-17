'use client';

import {
  BREADCRUMB_CLASS,
  BREADCRUMB_ROW_CLASS,
  DocumentLibraryFrame,
  DocumentLibraryToolbarCard,
  DocumentLibraryViewRow,
} from '@/components/dokumente/document-library-layout';
import { DocumentTableSkeleton } from '@/components/dokumente/document-library-table';
import { WorkContextSkeleton } from '@/components/dokumente/document-work-context-view';
import { PageHeaderActions } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

export const DOKUMENTE_SUBTITLE = 'Organisiere Dateien, Bilder, Verträge und Auftragsdokumente an einem Ort.';

type DokumenteSkeletonView = 'folders' | 'work' | 'all' | 'trash';

function DokumenteTableRowsSkeleton({ rowCount = 10 }: { rowCount?: number }) {
  return <DocumentTableSkeleton rowCount={rowCount} />;
}

function DokumenteWorkContextSkeleton() {
  return <WorkContextSkeleton />;
}

export function DokumenteTabContentSkeleton({ view }: { view: DokumenteSkeletonView }) {
  if (view === 'work') {
    return <DokumenteWorkContextSkeleton />;
  }

  return <DokumenteTableRowsSkeleton rowCount={10} />;
}

// The page owns the header; like the library, this fills its action slot.
export function DokumenteContentSkeleton() {
  return (
    <DocumentLibraryFrame>
      <PageHeaderActions>
        <Skeleton className="h-9 w-52" />
      </PageHeaderActions>

      <DocumentLibraryToolbarCard
        viewSwitch={
          <DocumentLibraryViewRow
            views={
              <>
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-8 w-32" />
              </>
            }
            trash={<Skeleton className="h-8 w-32" />}
          />
        }
        search={<Skeleton className="h-9 w-full" />}
        actions={<Skeleton className="h-9 shrink-0 lg:w-24" />}
      />

      <div className={BREADCRUMB_ROW_CLASS}>
        <div className={BREADCRUMB_CLASS}>
          <Skeleton className="h-5 w-20" />
        </div>
      </div>

      <DokumenteTableRowsSkeleton rowCount={9} />
    </DocumentLibraryFrame>
  );
}

export function DokumentePageSkeleton() {
  return (
    <PageShell>
      <PageHeader
        title="Dokumente"
        subtitle={DOKUMENTE_SUBTITLE}
        actions={<Skeleton className="h-9 w-52" />}
      />
      <PageBody>
        <DokumenteContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
