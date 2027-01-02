import { useState } from 'react';
import { DocumentLinkDialog } from '@/components/dokumente/document-link-dialog';
import { toDocumentLink } from '@/lib/documents/types';
import type { OrganizationDocument, UpdateDocumentLinksInput } from '@/lib/documents/types';
import { contractDocument } from './document-upload-boundaries';

// The projection is supplied by the document read, never inferred by the dialog.
export function DocumentLinksContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const query = new URLSearchParams(window.location.search);
  const original = !query.has('ordinary') && !query.has('retained') && !query.has('unclassified');
  const unclassified = query.has('ordinary') || query.has('unclassified');
  const document: OrganizationDocument = {
    ...contractDocument('offer-original', 'Angebot.pdf'),
    canAddLinks: !original,
    category: original || query.has('unclassified') ? 'offer' : 'other',
    archive: {
      documentDate: '2026-03-14',
      retentionClass: unclassified ? null : 'ten_years',
      retentionEndsOn: unclassified ? null : '2036-12-31',
      filedAt: null,
      filer: null,
    },
    links: [
      toDocumentLink(
        {
          id: 'existing-client-link',
          organization_id: 'contract-organization',
          document_id: 'offer-original',
          client_id: 'client-1',
          job_id: null,
          project_id: null,
          employee_id: null,
          request_id: null,
          equipment_id: null,
          service_case_id: null,
          maintenance_coverage_id: null,
          offer_id: null,
          created_by: 'contract-user',
          created_at: '2026-03-14T09:00:00Z',
        },
        { clientName: 'Hausverwaltung Lindenhof GmbH' },
      ),
    ],
  };
  return (
    <DocumentLinkDialog document={document} open={open} onOpenChange={setOpen} onComplete={() => undefined} />
  );
}

export async function updateDocumentLinks(input: UpdateDocumentLinksInput) {
  window.documentLinkWrites.push(input);
  return {
    success: true as const,
    addedCount: input.addJobIds?.length ?? 0,
    removedCount: input.removeLinkIds?.length ?? 0,
  };
}

declare global {
  interface Window {
    documentLinkWrites: UpdateDocumentLinksInput[];
  }
}
