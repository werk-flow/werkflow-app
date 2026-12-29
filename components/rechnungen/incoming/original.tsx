import { useState } from 'react';
import { DocumentPreviewPane, hasDocumentPreview } from '@/components/shared/document-original';
import { RecordRow } from '@/components/shared/record-rows';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Download, ExternalLink } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import type { ComponentProps } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { ErrorText } from '@/components/ui/error-text';
import { useGroupRead } from '@/hooks/use-group-read';
import { useClientRead } from '@/hooks/use-client-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useServerAction } from '@/hooks/use-server-action';
import { readInBackground } from '@/lib/data/background-read-client';
import { getDocumentSignedUrl, getDocumentViewSignedUrl } from '@/lib/documents/actions';
import { inlineSafeDisposition } from '@/lib/documents/types';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import { IncomingValues, IncomingLines } from './values';

const incomingPreviewError = 'Die Vorschau konnte nicht geladen werden.';

type IncomingOriginalProps = {
  snapshot: IncomingSnapshot;
  stale: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  organizationId: string;
};

export function IncomingOriginal({ snapshot, stale, organizationId }: IncomingOriginalProps) {
  const document = snapshot.record.document;
  const xml = snapshot.original;
  const previous = useGroupRead(xml === 'failed' ? null : (xml ?? 'none'), organizationId + document.id);
  const original = previous.shown;
  const file = { displayName: document.name, mimeType: document.mime_type?.toLowerCase() ?? null };
  const wide = useMediaQuery('(min-width: 48rem)');
  const canShow =
    original === 'none' &&
    inlineSafeDisposition(file.mimeType) === 'inline' &&
    file.mimeType !== 'text/plain' &&
    hasDocumentPreview(file);
  const preview = useClientRead({
    enabled: wide && canShow,
    deps: [organizationId, document.id],
    read: (signal) =>
      readInBackground('document-view-url', { organizationId, documentId: document.id }, signal),
    failureMessage: incomingPreviewError,
  });
  const [broken, setBroken] = useState<typeof preview.data>();
  const url = preview.data && preview.data !== broken ? preview.data.signedUrl : null;
  const { error, open } = useIncomingFile(document.id, canShow);
  return (
    <StaleRegion {...(previous.stale.stale ? previous.stale : stale)}>
      <Section
        title="Original"
        action={{
          label: canShow ? 'Öffnen' : 'Herunterladen',
          icon: canShow ? ExternalLink : Download,
          pending: open.isPending,
          onClick: () => void open.run(),
        }}
        state={{
          kind: 'ready',
          content: (
            <>
              {(!wide || !canShow) && (
                <RecordRow
                  kind="file"
                  icon="document"
                  title={document.name}
                  {...(canShow && file.mimeType === 'application/pdf' && { meta: 'PDF' })}
                />
              )}
              <ErrorText>{error}</ErrorText>
              {preview.failure && <SectionError failure={preview.failure} />}
              {wide && canShow && (!preview.failure || url) && (
                <div
                  className="h-[70dvh] overflow-hidden rounded-md bg-black"
                  onErrorCapture={() => setBroken(preview.data)}
                >
                  <DocumentPreviewPane
                    document={file}
                    error={preview.data && !url && !preview.loading ? incomingPreviewError : null}
                    signedUrl={url}
                    onRetry={preview.reload}
                    onClose={preview.reload}
                  />
                </div>
              )}
              {!original ? (
                <RegionLoadError title={incomingPreviewError} />
              ) : (
                typeof original !== 'string' && (
                  <>
                    <IncomingValues values={original} />
                    <IncomingLines lines={original.lines} />
                  </>
                )
              )}
            </>
          ),
        }}
      />
    </StaleRegion>
  );
}

function useIncomingFile(documentId: string, canShow: boolean) {
  const [error, setError] = useState<string | null>(null);
  const open = useServerAction(async () => {
    setError(null);
    const tab = window.open('about:blank', '_blank');
    if (!tab)
      return setError('Der Browser hat das Fenster blockiert. Erlaube Pop-ups und versuche es erneut.');
    tab.opener = null;
    const sign = canShow ? getDocumentViewSignedUrl : getDocumentSignedUrl;
    const result = await sign(documentId).catch(() => null);
    if (result?.success) return tab.location.replace(result.signedUrl);
    tab.close();
    setError('Der Download konnte nicht vorbereitet werden.');
  });
  return { error, open };
}
