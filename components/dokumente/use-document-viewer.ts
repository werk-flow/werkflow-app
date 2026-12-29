'use client';

import { useEffect, useRef, useState } from 'react';

import type { OrganizationDocument } from '@/lib/documents/types';

/**
 * The document shown in the viewer dialog. It starts with the document the
 * route links to and follows that route payload while it is the one on screen.
 * A failed read says nothing about the document: an open one stays, and the
 * linked one opens once a read succeeds.
 */
export function useDocumentViewer({
  initialDocument,
  initialDocumentId,
  readFailed,
}: {
  initialDocument: OrganizationDocument | null;
  initialDocumentId: string | null;
  readFailed: boolean;
}): {
  viewerDocument: OrganizationDocument | null;
  openDocumentViewer: (document: OrganizationDocument) => void;
  closeDocumentViewer: () => void;
} {
  const [viewerDocument, setViewerDocument] = useState<OrganizationDocument | null>(
    readFailed ? null : initialDocument,
  );
  const initialDocumentIdRef = useRef(readFailed ? null : initialDocumentId);

  useEffect(() => {
    if (readFailed) return;
    const viewingInitialDocument = viewerDocument?.id === initialDocumentIdRef.current;
    const initialDocumentChanged = initialDocumentIdRef.current !== initialDocumentId;
    initialDocumentIdRef.current = initialDocumentId;
    if (initialDocumentChanged || viewingInitialDocument) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- keep an open viewer synchronized with the authoritative route payload
      setViewerDocument(initialDocument);
    }
  }, [initialDocument, initialDocumentId, readFailed, viewerDocument?.id]);

  function openDocumentViewer(document: OrganizationDocument) {
    setViewerDocument(document);
  }

  function closeDocumentViewer() {
    setViewerDocument(null);
  }

  return { viewerDocument, openDocumentViewer, closeDocumentViewer };
}
