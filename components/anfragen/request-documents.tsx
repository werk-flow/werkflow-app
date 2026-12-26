'use client';

import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import type { OrganizationDocument } from '@/lib/documents/types';
import { REQUEST_DOCUMENTS_DESCRIPTION } from './request-frame';

/** The request's documents. An outdated list stays readable, takes no action and offers the read again. */
export function RequestDocuments({
  requestId,
  documents,
  canUpload,
  isOutdated,
}: {
  requestId: string;
  documents: OrganizationDocument[];
  canUpload: boolean;
  isOutdated: boolean;
}) {
  const { refresh } = useRouterRefresh();
  return (
    <StaleRegion stale={isOutdated} onRetry={async () => refresh()}>
      <ContextualDocumentsSection
        title="Dokumente & Bilder"
        description={REQUEST_DOCUMENTS_DESCRIPTION}
        documents={documents}
        documentTarget={{ kind: 'request', requestId }}
        canUpload={canUpload}
        emphasizeUpload={false}
        canManage
      />
    </StaleRegion>
  );
}
