import { loadDocumentPageContext } from '@/lib/documents/page-context';
import { parseListPage } from '@/lib/ui/list-pagination';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { DocumentLibraryContent } from '@/components/dokumente/document-library-content';
import { DokumentePageSkeleton } from '@/components/loading-states/dokumente-page-skeleton';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { getDocumentDetails } from '@/lib/documents/actions';
import { getDocumentFolderOptions } from '@/lib/documents/folder-actions';
import { getDocumentLibrary } from '@/lib/documents/library-actions';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type {
  DocumentDetailsResult,
  DocumentLibraryCategoryFilter,
  DocumentLibraryLinkFilter,
  DocumentLibrarySort,
  DocumentLibraryView,
} from '@/lib/documents/types';

type DokumentePageProps = {
  searchParams?: Promise<{
    page?: string;
    folderPage?: string;
    folder?: string;
    view?: string;
    q?: string;
    sort?: string;
    category?: string;
    link?: string;
    document?: string;
  }>;
};

function getDocumentView(value?: string): DocumentLibraryView {
  if (
    value === 'all' ||
    value === 'unorganized' ||
    value === 'work' ||
    value === 'jobs' ||
    value === 'projects' ||
    value === 'clients' ||
    value === 'employees' ||
    value === 'folders' ||
    value === 'photos' ||
    value === 'contracts' ||
    value === 'invoices' ||
    value === 'offers' ||
    value === 'reports' ||
    value === 'other' ||
    value === 'trash'
  ) {
    return value;
  }

  return 'folders';
}

function getDocumentSort(value?: string): DocumentLibrarySort {
  if (
    value === 'name' ||
    value === 'created_at' ||
    value === 'updated_at' ||
    value === 'size_bytes' ||
    value === 'type' ||
    value === 'category'
  ) {
    return value;
  }

  return 'name';
}

function getDocumentCategoryFilter(value?: string): DocumentLibraryCategoryFilter {
  if (
    value === 'photo' ||
    value === 'contract' ||
    value === 'invoice' ||
    value === 'offer' ||
    value === 'report' ||
    value === 'other'
  ) {
    return value;
  }

  return 'all';
}

function getDocumentLinkFilter(value?: string): DocumentLibraryLinkFilter {
  if (
    value === 'unlinked' ||
    value === 'jobs' ||
    value === 'projects' ||
    value === 'clients' ||
    value === 'employees'
  ) {
    return value;
  }

  return 'all';
}

/** What the details answer for a linked document that is not there for the caller; any other failure is a failed read. */
const DOCUMENT_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  'document_not_found',
  'not_authorized',
  'invalid_input',
]);

/** Whether the linked document could not be read. Without its versions or history the document itself is there. */
function linkedDocumentFailed(result: DocumentDetailsResult | null): boolean {
  return (
    result !== null && !result.success && !result.document && !DOCUMENT_UNAVAILABLE_CODES.has(result.error)
  );
}

async function DokumenteData({
  organizationId,
  page,
  folderPage,
  folderId,
  view,
  searchQuery,
  sort,
  category,
  linkFilter,
  initialDocumentId,
}: {
  organizationId: string;
  page: number;
  folderPage: number;
  folderId: string | null;
  view: DocumentLibraryView;
  searchQuery: string;
  sort: DocumentLibrarySort;
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
  initialDocumentId: string | null;
}) {
  const [libraryResult, folderOptionsResult, initialDocumentResult] = await Promise.all([
    getDocumentLibrary({
      page,
      folderPage,
      folderId,
      view,
      searchQuery,
      sort,
      category,
      linkFilter,
    }),
    getDocumentFolderOptions(),
    initialDocumentId ? getDocumentDetails(initialDocumentId) : Promise.resolve(null),
  ]);

  const request = {
    organizationId,
    page,
    folderPage,
    view,
    searchQuery,
    category,
    linkFilter,
    currentFolderId: folderId,
    initialDocumentId,
    initialDocument: initialDocumentResult?.document ?? null,
  };

  // The folder list feeds the move dialog; without it every folder would look empty.
  if (!libraryResult.success || !folderOptionsResult.success || linkedDocumentFailed(initialDocumentResult))
    return <DocumentLibraryContent request={request} data={null} />;

  const { total, folderTotal, breadcrumbs, folders, documents } = libraryResult;
  const context =
    view === 'work'
      ? await loadDocumentPageContext(documents)
      : { jobs: [], projects: [], clients: [], employees: [] };
  const allFolders = folderOptionsResult.folders;
  return (
    <DocumentLibraryContent
      request={request}
      data={{ total, folderTotal, breadcrumbs, folders, allFolders, documents, ...context }}
    />
  );
}

export default async function DokumentePage({ searchParams }: DokumentePageProps) {
  const { membership } = await resolvePageMembership();
  const resolvedSearchParams = searchParams ? await searchParams : {};

  if (!membership) {
    return (
      <ListPage title="Dokumente">
        <ListPageContent
          results={{
            kind: 'ready',
            content: <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>,
          }}
        />
      </ListPage>
    );
  }

  if (!canDoOfficeWork(membership.role)) {
    redirect('/dashboard');
  }

  const folderId = resolvedSearchParams.folder?.trim() || null;
  const view = folderId ? 'folders' : getDocumentView(resolvedSearchParams.view);
  const searchQuery = resolvedSearchParams.q?.trim() || '';
  const sort = getDocumentSort(resolvedSearchParams.sort);
  const category = getDocumentCategoryFilter(resolvedSearchParams.category);
  const linkFilter = getDocumentLinkFilter(resolvedSearchParams.link);
  const initialDocumentId = resolvedSearchParams.document?.trim() || null;

  return (
    <Suspense fallback={<DokumentePageSkeleton view={view} inFolder={folderId !== null} />}>
      <DokumenteData
        organizationId={membership.orgId}
        page={parseListPage(resolvedSearchParams.page)}
        folderPage={parseListPage(resolvedSearchParams.folderPage)}
        folderId={folderId}
        view={view}
        searchQuery={searchQuery}
        sort={sort}
        category={category}
        linkFilter={linkFilter}
        initialDocumentId={initialDocumentId}
      />
    </Suspense>
  );
}
