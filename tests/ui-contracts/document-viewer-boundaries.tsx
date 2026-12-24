import { useState } from 'react';
import { DocumentViewerDialog } from '@/components/dokumente/document-viewer-dialog';
import { Button } from '@/components/ui/button';
import type { OrganizationDocument } from '@/lib/documents/types';

const document: OrganizationDocument = {
  canAddLinks: true,
  id: 'contract-document',
  organizationId: 'contract-organization',
  folderId: null,
  category: 'invoice',
  storageBucket: 'documents',
  storagePath: 'contract-organization/contract-document/rechnung.pdf',
  originalFileName: 'rechnung.pdf',
  displayName: 'Rechnung 17 für die neue Steigleitung in Haus 3, Strang 5 bis 9.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  uploadedBy: 'contract-office',
  copiedFromDocumentId: null,
  currentVersionNumber: 1,
  deletedAt: null,
  deletedBy: null,
  deleteReason: null,
  metadata: {},
  createdAt: '2026-03-14T09:00:00.000Z',
  updatedAt: '2026-03-14T09:00:00.000Z',
  uploader: null,
  links: [],
  origin: { sourceSystem: null, sourceReference: null },
  archive: {
    documentDate: '2026-03-14',
    retentionClass: 'ten_years',
    retentionEndsOn: '2036-12-31',
    filedAt: null,
    filer: null,
  },
};

export function DocumentViewerContractFixture() {
  const [open, setOpen] = useState(false);
  const displayName = window.uiContractFiles?.[0] ?? document.displayName;
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpen(true)}>Dokument öffnen</Button>
      <DocumentViewerDialog document={{ ...document, displayName }} open={open} onOpenChange={setOpen} />
    </main>
  );
}

export function useOrganization() {
  return { activeOrgId: 'contract-organization' };
}
export async function readInBackground() {
  return { success: true, signedUrl: 'http://localhost/contract.pdf' };
}
export async function getDocumentSignedUrl() {
  return { success: true, signedUrl: 'http://localhost/contract.pdf' };
}
