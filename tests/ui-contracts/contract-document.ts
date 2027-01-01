import type { OrganizationDocument } from '@/lib/documents/types';

export function contractDocument(documentId: string, fileName: string): OrganizationDocument {
  return {
    canAddLinks: true,
    id: documentId,
    organizationId: 'contract-organization',
    folderId: null,
    category: 'other',
    storageBucket: 'contract-bucket',
    storagePath: `contract-organization/${documentId}/${fileName}`,
    originalFileName: fileName,
    displayName: fileName,
    mimeType: fileName.endsWith('.png') ? 'image/png' : 'application/pdf',
    sizeBytes: 64,
    uploadedBy: 'contract-user',
    copiedFromDocumentId: null,
    currentVersionNumber: 1,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    metadata: {},
    createdAt: '2026-11-02T08:00:00.000Z',
    updatedAt: '2026-11-02T08:00:00.000Z',
    uploader: null,
    links: [],
    origin: { sourceSystem: null, sourceReference: null },
    archive: null,
  };
}
