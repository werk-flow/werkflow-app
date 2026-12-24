'use client';

import { formatBerlinDateTime as formatDate } from '@/lib/utils';
import { formatFileSize } from '@/lib/documents/format';
import { type ReactNode, useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Info, Maximize2, Minimize2 } from 'lucide-react';

import { PdfFrame } from '@/components/shared/pdf-frame';
import { ZoomableImage } from '@/components/ui/photo-viewer';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { readInBackground } from '@/lib/data/background-read-client';
import { getDocumentSignedUrl } from '@/lib/documents/actions';
import type { OrganizationDocument } from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import { useServerAction } from '@/hooks/use-server-action';

type DocumentViewerDialogProps = {
  document: OrganizationDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function canPreviewImage(document: OrganizationDocument): boolean {
  return Boolean(document.mimeType?.startsWith('image/'));
}

function canPreviewPdf(document: OrganizationDocument): boolean {
  return document.mimeType === 'application/pdf' || document.displayName.toLowerCase().endsWith('.pdf');
}

/** The failed preview read, with the retry that requests a new preview URL. */
function DocumentPreviewError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <FileText className="size-10 text-white/50" />
      <ErrorText className="text-viewer-error">{error}</ErrorText>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-white/15 bg-white/10 text-white hover:bg-white/15 hover:text-white"
        onClick={onRetry}
      >
        Erneut versuchen
      </Button>
    </div>
  );
}

type DocumentPreview = {
  documentId: string;
  signedUrl: string | null;
  error: string | null;
};

/** Reads the preview URL of one document; a failed read resolves to the preview error. */
async function readDocumentPreview(
  documentId: string,
  organizationId: string | null | undefined,
  signal: AbortSignal,
): Promise<DocumentPreview> {
  const previewError = {
    documentId,
    signedUrl: null,
    error: 'Die Vorschau konnte nicht geladen werden.',
  };

  // The background read never rejects; a failed read shows the error with its retry.
  const result = await readInBackground(
    'document-view-url',
    { organizationId: organizationId ?? '', documentId },
    signal,
  );
  return result.success ? { documentId, signedUrl: result.signedUrl, error: null } : previewError;
}

function useDocumentDownload(document: OrganizationDocument | null) {
  const { run: runDownload, isPending } = useServerAction(getDocumentSignedUrl);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // The download error sits beside its button; the preview pane keeps showing
  // the file (feedback canon: failure at the point of action).
  function handleDownload() {
    if (!document) return;
    setDownloadError(null);

    void (async () => {
      try {
        const result = await runDownload(document.id);
        if (!result.success) {
          setDownloadError('Der Download konnte nicht vorbereitet werden.');
          return;
        }
        window.open(result.signedUrl, '_blank', 'noopener,noreferrer');
      } catch {
        setDownloadError('Der Download konnte nicht vorbereitet werden.');
      }
    })();
  }

  return { isPending, downloadError, setDownloadError, handleDownload };
}

function useDocumentViewerState({ document, open }: Pick<DocumentViewerDialogProps, 'document' | 'open'>) {
  const { activeOrgId } = useOrganization();
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const download = useDocumentDownload(document);
  const [isExpanded, setIsExpanded] = useState(false);
  const [previewReloadCount, setPreviewReloadCount] = useState(0);

  useEffect(() => {
    if (!open || !document) {
      return;
    }

    const controller = new AbortController();
    void readDocumentPreview(document.id, activeOrgId, controller.signal).then((nextPreview) => {
      if (controller.signal.aborted) return;
      setPreview(nextPreview);
    });

    return () => controller.abort();
  }, [activeOrgId, document, open, previewReloadCount]);

  function retryPreview() {
    setPreview(null);
    setPreviewReloadCount((count) => count + 1);
  }

  const supportsPreview = document ? canPreviewImage(document) || canPreviewPdf(document) : false;
  const activePreview = document && preview?.documentId === document.id ? preview : null;
  const signedUrl = activePreview?.signedUrl ?? null;
  const error = activePreview?.error ?? null;

  return { ...download, isExpanded, setIsExpanded, retryPreview, supportsPreview, signedUrl, error };
}

type DocumentViewerActionsProps = {
  isExpanded: boolean;
  onToggleExpanded: () => void;
  newTabUrl: string | null;
  /** The download button, written in the dialog so its pending binding stays visible there. */
  children: ReactNode;
};

function DocumentViewerActions({
  isExpanded,
  onToggleExpanded,
  newTabUrl,
  children,
}: DocumentViewerActionsProps) {
  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-white/15 bg-white/10 text-white hover:bg-white/15 hover:text-white"
        onClick={onToggleExpanded}
      >
        {isExpanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        {isExpanded ? 'Kompakt' : 'Vollbild'}
      </Button>
      {newTabUrl && (
        <Button type="button" variant="outline" size="sm" asChild>
          <a
            href={newTabUrl}
            target="_blank"
            rel="noreferrer"
            className="border-white/15 bg-white/10 text-white hover:bg-white/15 hover:text-white"
          >
            <ExternalLink className="size-4" />
            Neuer Tab
          </a>
        </Button>
      )}
      {children}
    </div>
  );
}

type DocumentPreviewPaneProps = {
  document: OrganizationDocument;
  error: string | null;
  signedUrl: string | null;
  onRetry: () => void;
  /** A swipe down on an image closes the viewer. */
  onClose: () => void;
};

/** The preview of one document: its error, a loading skeleton, the image or PDF, or a hint. */
function DocumentPreviewPane({ document, error, signedUrl, onRetry, onClose }: DocumentPreviewPaneProps) {
  if (error) return <DocumentPreviewError error={error} onRetry={onRetry} />;
  if (!signedUrl) {
    return (
      <div className="flex h-full items-center justify-center p-6" role="status" aria-busy="true">
        <span className="sr-only">Vorschau wird geladen.</span>
        <Skeleton className="h-full max-h-[70dvh] w-full max-w-3xl bg-white/10" />
      </div>
    );
  }
  if (canPreviewImage(document)) {
    return (
      <div className="h-full p-6">
        <ZoomableImage src={signedUrl} alt={document.displayName} onSwipeDown={onClose} />
      </div>
    );
  }
  if (canPreviewPdf(document)) {
    return (
      <div
        role="region"
        aria-label={`Vorschau ${document.displayName}`}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the named preview region takes focus so keyboard users can scroll while the embedded PDF stays out of the tab order
        tabIndex={0}
        className="h-full overflow-y-auto"
      >
        <PdfFrame url={signedUrl} title={document.displayName} loadingLabel="Vorschau wird geladen." />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <FileText className="size-10 text-white/50" />
      <p className="max-w-md text-sm text-white/70">
        Für diesen Dateityp gibt es noch keine direkte Vorschau.
      </p>
    </div>
  );
}

function DocumentViewerInfo({ document }: { document: OrganizationDocument }) {
  return (
    <aside className="hidden border-l border-white/10 bg-black p-4 text-sm text-white/80 xl:block">
      <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-white/50">
        <Info className="size-3.5" />
        Dateiinformationen
      </p>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className="text-white/50">Originaldatei</dt>
          <dd className="mt-0.5 break-words font-medium">{document.originalFileName}</dd>
        </div>
        <div>
          <dt className="text-white/50">Dateigröße</dt>
          <dd className="mt-0.5">{formatFileSize(document.sizeBytes)}</dd>
        </div>
        <div>
          <dt className="text-white/50">Hochgeladen</dt>
          <dd className="mt-0.5">{formatDate(document.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-white/50">Geändert</dt>
          <dd className="mt-0.5">{formatDate(document.updatedAt)}</dd>
        </div>
      </dl>
    </aside>
  );
}

export function DocumentViewerDialog({ document, open, onOpenChange }: DocumentViewerDialogProps) {
  const viewer = useDocumentViewerState({ document, open });
  const { isExpanded, signedUrl } = viewer;

  return (
    // eslint-disable-next-line ui/dialog-pending-while-waiting -- the download button reads a signed link and writes nothing; closing the viewer while it prepares loses nothing
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) viewer.setDownloadError(null);
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className={cn(
          'flex !h-[96dvh] !max-h-[96dvh] !w-[min(1680px,96vw)] !max-w-none flex-col gap-0 overflow-hidden bg-black p-0 text-white sm:!max-w-none',
          isExpanded && '!h-dvh !max-h-dvh !w-screen rounded-none border-0 sm:!max-w-none',
        )}
      >
        {/* A long name scrolls in its half of the viewer; the actions stay in view beside or below it. */}
        <DialogHeader className="max-h-1/2 shrink-0 overflow-y-auto border-b border-white/10 bg-black/95 px-4 pt-3 pb-0">
          <div className="flex min-w-0 flex-col md:flex-row md:items-center md:justify-between md:gap-3">
            <div className="min-w-0 md:pb-3">
              <DialogTitle className="text-white">{document?.displayName ?? 'Dokument'}</DialogTitle>
              <DialogDescription className="truncate text-white/60">
                {document
                  ? `${formatFileSize(document.sizeBytes)} · geändert ${formatDate(document.updatedAt)}`
                  : 'Vorschau für PDFs und Bilder.'}
              </DialogDescription>
            </div>
            <div className="sticky inset-y-0 shrink-0 space-y-2 bg-black py-3 md:pt-0">
              <DocumentViewerActions
                isExpanded={isExpanded}
                onToggleExpanded={() => viewer.setIsExpanded((current) => !current)}
                newTabUrl={signedUrl && viewer.supportsPreview ? signedUrl : null}
              >
                <Button
                  pending={viewer.isPending}
                  type="button"
                  size="sm"
                  onClick={viewer.handleDownload}
                  disabled={viewer.isPending}
                >
                  <Download className="size-4" />
                  Herunterladen
                </Button>
              </DocumentViewerActions>
              <ErrorText className="text-viewer-error md:text-right">{viewer.downloadError}</ErrorText>
            </div>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 bg-black xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-h-0 overflow-hidden bg-black/80">
            {document ? (
              <DocumentPreviewPane
                document={document}
                error={viewer.error}
                signedUrl={signedUrl}
                onRetry={viewer.retryPreview}
                onClose={() => onOpenChange(false)}
              />
            ) : null}
          </div>

          {document && <DocumentViewerInfo document={document} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
