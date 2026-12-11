import { useState } from 'react';
import { DocumentLinkDialog } from '@/components/dokumente/document-link-dialog';
import { toDocumentLink } from '@/lib/documents/types';
import type { UpdateDocumentLinksInput } from '@/lib/documents/types';
import { contractDocument } from './document-upload-boundaries';

// The projection is supplied by the document read, never inferred by the dialog.
export function DocumentLinksContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const ordinary = new URLSearchParams(window.location.search).has('ordinary');
  const document = {
    ...contractDocument('offer-original', 'Angebot.pdf'),
    canAddLinks: ordinary,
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
