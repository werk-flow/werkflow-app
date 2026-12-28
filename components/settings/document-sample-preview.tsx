'use client';

import { SampleFile, SampleFrame } from '@/components/settings/document-parts';
import { PdfFrame, usePdfRead } from '@/components/shared/pdf-frame';
import { SectionError } from '@/components/ui/section-error';

/** The route handler that renders the Musterangebot for Admin and Büro. */
const SAMPLE_OFFER_PATH = '/api/musterangebot';

/**
 * The Musterangebot as the PDF a customer receives, shown inline, to open or download. A
 * saved change of the company profile renders it anew.
 */
export function DocumentSamplePreview({ profileUpdatedAt }: { profileUpdatedAt: string | null }) {
  const sample = usePdfRead({
    path: SAMPLE_OFFER_PATH,
    deps: [profileUpdatedAt],
    failureMessage: 'Das Musterangebot konnte nicht erstellt werden.',
  });

  return (
    <SampleFrame>
      {sample.failure ? (
        <SectionError failure={sample.failure} />
      ) : (
        <>
          <SampleFile url={sample.data?.url} />
          <PdfFrame
            url={sample.data?.url}
            title="Musterangebot"
            loadingLabel="Musterangebot wird erstellt."
          />
        </>
      )}
    </SampleFrame>
  );
}
