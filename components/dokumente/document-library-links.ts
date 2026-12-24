import type { MouseEvent as ReactMouseEvent } from 'react';

import type {
  DocumentLibraryCategoryFilter,
  DocumentLibraryLinkFilter,
  DocumentLibraryView,
  DocumentLink,
  OrganizationDocument,
} from '@/lib/documents/types';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import { offerDetailHref, requestDetailHref, requestWorkHref } from '@/lib/requests/types';

/** URLs of the document library's views, folders and searches. */

export function getFolderHref(folderId: string | null): string {
  return folderId ? `/dokumente?folder=${encodeURIComponent(folderId)}` : '/dokumente';
}

/** The library with one document open. A deleted one opens only from the Papierkorb itself. */
export function getDocumentHref({ id, deletedAt }: Pick<OrganizationDocument, 'id' | 'deletedAt'>): string {
  return deletedAt ? '/dokumente?view=trash' : `/dokumente?document=${encodeURIComponent(id)}`;
}

/** The page of the record a document is linked to; null while the record's address is not known. */
export function getDocumentLinkHref(link: DocumentLink): string | null {
  if (link.jobId) return jobDetailHref({ id: link.jobId, jobNumber: link.jobNumber });
  if (link.clientId) return `/kunden/${encodeURIComponent(link.clientId)}`;
  if (link.employeeId) return `/mitarbeiter/${encodeURIComponent(link.employeeId)}`;
  if (link.requestId) return requestDetailHref(link.requestId);
  if (link.equipmentId) {
    return link.equipmentNumber && `/service/anlagen/${encodeURIComponent(link.equipmentNumber)}`;
  }
  if (link.serviceCaseId) {
    return requestWorkHref({ kind: 'service_case', id: link.serviceCaseId, number: link.serviceCaseNumber });
  }
  if (link.offerId) return offerDetailHref(link.offerId);
  if (link.maintenanceCoverageId) {
    return link.maintenanceCoverageNumber && maintenanceContractHref(link.maintenanceCoverageNumber);
  }
  return link.projectId && projectDetailHref({ id: link.projectId, projectNumber: link.projectNumber });
}

export function shouldUseDefaultLinkBehavior(event: ReactMouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function getViewHref({
  view,
  searchQuery,
  category,
  linkFilter,
}: {
  view: DocumentLibraryView;
  searchQuery: string;
  category?: DocumentLibraryCategoryFilter;
  linkFilter?: DocumentLibraryLinkFilter;
}): string {
  const params = new URLSearchParams();
  params.set('view', view);
  if (searchQuery.trim()) params.set('q', searchQuery.trim());
  if (view === 'all' && category && category !== 'all') params.set('category', category);
  if (view === 'all' && linkFilter && linkFilter !== 'all') params.set('link', linkFilter);
  return `/dokumente?${params.toString()}`;
}

/** The URL of the current view or folder with a changed search or filter. */
export function getSearchHref({
  view,
  currentFolderId,
  searchQuery,
  category,
  linkFilter,
}: {
  view: DocumentLibraryView;
  currentFolderId: string | null;
  searchQuery: string;
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
}): string {
  const params = new URLSearchParams();
  if (view !== 'folders') params.set('view', view);
  if (currentFolderId) params.set('folder', currentFolderId);
  if (searchQuery.trim()) params.set('q', searchQuery.trim());
  if (view === 'all' && category !== 'all') {
    params.set('category', category);
  }
  if (view === 'all' && linkFilter !== 'all') {
    params.set('link', linkFilter);
  }
  return `/dokumente${params.size > 0 ? `?${params.toString()}` : ''}`;
}
