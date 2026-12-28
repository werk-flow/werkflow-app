import { RegionLoadError } from '@/components/shared/region-load-error';
import { loadDocumentPageContext } from '@/lib/documents/page-context';
import { parseListPage } from '@/lib/ui/list-pagination';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { DocumentLibraryContent } from '@/components/dokumente/document-library-content';
import {
  DOKUMENTE_SUBTITLE,
  DokumenteContentSkeleton,
} from '@/components/loading-states/dokumente-page-skeleton';
import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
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

  // The folder list feeds the move dialog; without it every folder would look empty.
  if (!libraryResult.success || !folderOptionsResult.success || linkedDocumentFailed(initialDocumentResult)) {
    return (
      <RegionLoadError title="Dokumente konnten nicht geladen werden">
        Die Dokumentenbibliothek ist gerade nicht erreichbar. Deine Dateien sind davon nicht betroffen.
      </RegionLoadError>
    );
  }

  const allFolders = folderOptionsResult.folders;
  const { jobs, projects, clients, employees } =
    view === 'work'
      ? await loadDocumentPageContext(libraryResult.documents)
      : { jobs: [], projects: [], clients: [], employees: [] };
  const initialDocument = initialDocumentResult?.document ?? null;

  return (
    <DocumentLibraryContent
      organizationId={organizationId}
      page={page}
      total={libraryResult.total}
      folderPage={folderPage}
      folderTotal={libraryResult.folderTotal}
      view={view}
      searchQuery={searchQuery}
      category={category}
      linkFilter={linkFilter}
      currentFolderId={folderId}
      breadcrumbs={libraryResult.breadcrumbs}
      folders={libraryResult.folders}
      allFolders={allFolders}
      documents={libraryResult.documents}
      jobs={jobs}
      projects={projects}
      clients={clients}
      employees={employees}
      initialDocumentId={initialDocumentId}
      initialDocument={initialDocument}
      initialDocumentUnavailable={Boolean(initialDocumentId) && !initialDocument}
    />
  );
}

export default async function DokumentePage({ searchParams }: DokumentePageProps) {
  const { membership } = await resolvePageMembership();
  const resolvedSearchParams = searchParams ? await searchParams : {};

  if (!membership) {
    return (
      <PageShell>
        <PageHeader title="Dokumente" />
        <PageBody>
          <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>
        </PageBody>
      </PageShell>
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

  // The header paints before the data. Its action menu needs the loaded
  // library, so the suspended content fills the header slot.
  return (
    <PageHeaderSlotProvider>
      <PageShell>
        <PageHeader title="Dokumente" subtitle={DOKUMENTE_SUBTITLE} actions={<PageHeaderSlot />} />
        <PageBody>
          <Suspense fallback={<DokumenteContentSkeleton />}>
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
        </PageBody>
      </PageShell>
    </PageHeaderSlotProvider>
  );
}
