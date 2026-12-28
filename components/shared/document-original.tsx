'use client';

import { FileText } from 'lucide-react';
import { PdfFrame } from '@/components/shared/pdf-frame';
import { ZoomableImage } from '@/components/ui/photo-viewer';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import type { OrganizationDocument } from '@/lib/documents/types';

type PreviewFile = Pick<OrganizationDocument, 'mimeType' | 'displayName'>;

export function hasDocumentPreview(document: PreviewFile) {
  return canPreviewImage(document) || canPreviewPdf(document);
}

function canPreviewImage(document: PreviewFile): boolean {
  return Boolean(document.mimeType?.startsWith('image/'));
}

function canPreviewPdf(document: PreviewFile): boolean {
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

type DocumentPreviewPaneProps = {
  document: PreviewFile;
  error: string | null;
  signedUrl: string | null;
  onRetry: () => void;
  /** A swipe down on an image closes the viewer. */
  onClose: () => void;
};

/** The preview of one document: its error, a loading skeleton, the image or PDF, or a hint. */
export function DocumentPreviewPane({
  document,
  error,
  signedUrl,
  onRetry,
  onClose,
}: DocumentPreviewPaneProps) {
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
